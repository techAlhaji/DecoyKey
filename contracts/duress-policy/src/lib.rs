#![no_std]

use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contracterror, contractimpl, contracttype, panic_with_error, symbol_short,
    Address, Env, Symbol, TryIntoVal, Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, Signer},
};

/// Persistent storage TTL parameters (in ledgers; ~5s/ledger).
/// Threshold: ~30 days (518,400 ledgers). Extend to: ~60 days (1,036,800 ledgers).
const TTL_THRESHOLD: u32 = 518_400;
const TTL_EXTEND_TO: u32 = 1_036_800;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum DuressError {
    AlreadyInstalled = 1,
    NotInstalled = 2,
    InvalidParams = 3,
    UnauthorizedSigner = 4,
    AccountLocked = 5,
    ApproveNotAllowed = 6,
    DuressActionNotAllowed = 7,
    DecoyCapExceeded = 8,
    CannotUninstallWhileLocked = 9,
    NotLocked = 10,
    RecoveryAlreadyRequested = 11,
    RecoveryNotRequested = 12,
    TimelockNotElapsed = 13,
    AdminOperationNotAllowed = 14,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum DuressStorageKey {
    /// Segregated per (smart_account, context_rule_id).
    AccountContext(Address, u32),
    /// Maps a smart_account to its active installed context_rule_id.
    ActiveRule(Address),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct DuressInstallParams {
    pub normal_signer: Signer,
    pub duress_signer: Signer,
    /// Separate recovery address (not a normal/duress signer on the smart account).
    pub recovery_address: Address,
    /// Maximum stroops permitted on a single duress-triggering decoy transfer (0 = decoy_checkin only).
    pub decoy_cap: i128,
    /// Minimum ledgers required between request_recovery and complete_recovery.
    pub recovery_delay_ledgers: u32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct DuressState {
    pub context_rule_id: u32,
    pub normal_signer: Signer,
    pub duress_signer: Signer,
    pub recovery_address: Address,
    pub decoy_cap: i128,
    pub recovery_delay_ledgers: u32,
    pub locked: bool,
    pub locked_at_ledger: u32,
    pub recovery_requested_at: Option<u32>,
}

#[contract]
pub struct DuressPolicy;

fn extend_account_ttl(e: &Env, smart_account: &Address, rule_id: u32) {
    let ctx_key = DuressStorageKey::AccountContext(smart_account.clone(), rule_id);
    let active_key = DuressStorageKey::ActiveRule(smart_account.clone());
    if e.storage().persistent().has(&ctx_key) {
        e.storage()
            .persistent()
            .extend_ttl(&ctx_key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    if e.storage().persistent().has(&active_key) {
        e.storage()
            .persistent()
            .extend_ttl(&active_key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
}

fn load_state(e: &Env, smart_account: &Address, context_rule_id: u32) -> DuressState {
    let key = DuressStorageKey::AccountContext(smart_account.clone(), context_rule_id);
    let state: DuressState = e
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| panic_with_error!(e, DuressError::NotInstalled));
    extend_account_ttl(e, smart_account, context_rule_id);
    state
}

fn load_active_state(e: &Env, smart_account: &Address) -> DuressState {
    let active_key = DuressStorageKey::ActiveRule(smart_account.clone());
    let rule_id: u32 = e
        .storage()
        .persistent()
        .get(&active_key)
        .unwrap_or_else(|| panic_with_error!(e, DuressError::NotInstalled));
    load_state(e, smart_account, rule_id)
}

fn save_state(e: &Env, smart_account: &Address, state: &DuressState) {
    let key = DuressStorageKey::AccountContext(smart_account.clone(), state.context_rule_id);
    e.storage().persistent().set(&key, state);
    extend_account_ttl(e, smart_account, state.context_rule_id);
}

#[contractimpl]
impl Policy for DuressPolicy {
    type AccountParams = DuressInstallParams;

    fn install(
        e: &Env,
        install_params: Self::AccountParams,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        let active_key = DuressStorageKey::ActiveRule(smart_account.clone());
        let ctx_key = DuressStorageKey::AccountContext(smart_account.clone(), context_rule.id);

        if e.storage().persistent().has(&active_key) || e.storage().persistent().has(&ctx_key) {
            panic_with_error!(e, DuressError::AlreadyInstalled);
        }

        // Validate distinct signers and sane parameters.
        if install_params.normal_signer == install_params.duress_signer {
            panic_with_error!(e, DuressError::InvalidParams);
        }
        if install_params.decoy_cap < 0 || install_params.recovery_delay_ledgers == 0 {
            panic_with_error!(e, DuressError::InvalidParams);
        }
        // Recovery address must not be the smart account itself, nor equal to a delegated normal/duress signer.
        if install_params.recovery_address == smart_account {
            panic_with_error!(e, DuressError::InvalidParams);
        }
        let recovery_as_delegated = Signer::Delegated(install_params.recovery_address.clone());
        if install_params.normal_signer == recovery_as_delegated
            || install_params.duress_signer == recovery_as_delegated
        {
            panic_with_error!(e, DuressError::InvalidParams);
        }

        let state = DuressState {
            context_rule_id: context_rule.id,
            normal_signer: install_params.normal_signer,
            duress_signer: install_params.duress_signer,
            recovery_address: install_params.recovery_address,
            decoy_cap: install_params.decoy_cap,
            recovery_delay_ledgers: install_params.recovery_delay_ledgers,
            locked: false,
            locked_at_ledger: 0,
            recovery_requested_at: None,
        };

        e.storage().persistent().set(&active_key, &context_rule.id);
        save_state(e, &smart_account, &state);
    }

    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        let mut state = load_state(e, &smart_account, context_rule.id);

        // Mandatory explicit authenticated signer validation.
        if authenticated_signers.is_empty() {
            panic_with_error!(e, DuressError::UnauthorizedSigner);
        }

        let mut has_normal = false;
        let mut has_duress = false;
        for signer in authenticated_signers.iter() {
            if signer == state.normal_signer {
                has_normal = true;
            }
            if signer == state.duress_signer {
                has_duress = true;
            }
        }
        if !has_normal && !has_duress {
            panic_with_error!(e, DuressError::UnauthorizedSigner);
        }

        // Reject SEP-41 `approve` unconditionally (before and after duress activation)
        // to prevent allowance creation that could later be drained via transfer_from / burn_from.
        if let Context::Contract(ContractContext { ref fn_name, .. }) = context {
            if *fn_name == symbol_short!("approve") {
                panic_with_error!(e, DuressError::ApproveNotAllowed);
            }
        }

        // Once locked, reject ALL operations through this rule (transfers, burns, contract calls,
        // deployments, and smart-account self-management such as remove_policy / add_signer).
        if state.locked {
            panic_with_error!(e, DuressError::AccountLocked);
        }

        // Strict default-deny on ALL account-administration operations, upgrades, mediated `execute`,
        // contract deployments, and direct policy-contract administration — EVEN WHILE UNLOCKED.
        // This prevents NormalSigner or DuressSigner from removing DuressPolicy, adding policy-less
        // or token-specific bypass rules, modifying/removing Rule 0, upgrading the smart account,
        // or smuggling `approve` via `smart_account.execute(...)`.
        match context {
            Context::Contract(ContractContext {
                ref contract,
                ref fn_name,
                ..
            }) => {
                if *contract == smart_account {
                    panic_with_error!(e, DuressError::AdminOperationNotAllowed);
                }
                if *contract == e.current_contract_address()
                    && !(has_duress && *fn_name == Symbol::new(e, "decoy_checkin"))
                {
                    panic_with_error!(e, DuressError::AdminOperationNotAllowed);
                }
            }
            // Reject CreateContractHostFn / CreateContractWithCtorHostFn (deployments).
            _ => panic_with_error!(e, DuressError::AdminOperationNotAllowed),
        }

        // Duress activation path (takes precedence if duress signer is present).
        if has_duress {
            match context {
                Context::Contract(ContractContext {
                    contract,
                    fn_name,
                    args,
                }) => {
                    let is_decoy_checkin = contract == e.current_contract_address()
                        && fn_name == Symbol::new(e, "decoy_checkin");

                    let is_bounded_decoy_transfer = if fn_name == symbol_short!("transfer") {
                        // SEP-41 transfer(from, to, amount): amount is args[2]
                        let amount: i128 = args
                            .get(2)
                            .and_then(|v| v.try_into_val(e).ok())
                            .unwrap_or_else(|| {
                                panic_with_error!(e, DuressError::DuressActionNotAllowed)
                            });
                        if amount < 0 || amount > state.decoy_cap {
                            panic_with_error!(e, DuressError::DecoyCapExceeded);
                        }
                        true
                    } else {
                        false
                    };

                    if !is_decoy_checkin && !is_bounded_decoy_transfer {
                        panic_with_error!(e, DuressError::DuressActionNotAllowed);
                    }
                }
                _ => panic_with_error!(e, DuressError::DuressActionNotAllowed),
            }

            // Commit persistent lockdown state. Returning Ok allows the transaction to succeed
            // so Soroban persists this write on-chain.
            state.locked = true;
            state.locked_at_ledger = e.ledger().sequence();
            state.recovery_requested_at = None;
            save_state(e, &smart_account, &state);
            return;
        }

        // Normal unlocked path: `has_normal == true`, `state.locked == false`,
        // not `approve`, not a smart-account admin/upgrade/execute call, not a policy admin call,
        // and not a contract deployment.
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();

        let state = load_state(e, &smart_account, context_rule.id);
        if state.locked {
            panic_with_error!(e, DuressError::CannotUninstallWhileLocked);
        }

        let ctx_key = DuressStorageKey::AccountContext(smart_account.clone(), context_rule.id);
        let active_key = DuressStorageKey::ActiveRule(smart_account.clone());
        e.storage().persistent().remove(&ctx_key);
        e.storage().persistent().remove(&active_key);
    }
}

#[contractimpl]
impl DuressPolicy {
    /// Benign target for zero-loss duress activation.
    /// Does not mutate state itself; lockdown is written by `enforce` when `duress_signer` signs.
    pub fn decoy_checkin(e: &Env, smart_account: Address) {
        smart_account.require_auth();
        let _ = e;
    }

    /// Step 1 of timelocked recovery. Authorized strictly by `state.recovery_address`.
    pub fn request_recovery(e: &Env, smart_account: Address) {
        let mut state = load_active_state(e, &smart_account);
        state.recovery_address.require_auth();

        if !state.locked {
            panic_with_error!(e, DuressError::NotLocked);
        }
        if state.recovery_requested_at.is_some() {
            panic_with_error!(e, DuressError::RecoveryAlreadyRequested);
        }

        state.recovery_requested_at = Some(e.ledger().sequence());
        save_state(e, &smart_account, &state);
    }

    /// Step 2 of timelocked recovery. Authorized strictly by `state.recovery_address`
    /// after `recovery_delay_ledgers` have elapsed.
    pub fn complete_recovery(e: &Env, smart_account: Address) {
        let mut state = load_active_state(e, &smart_account);
        state.recovery_address.require_auth();

        if !state.locked {
            panic_with_error!(e, DuressError::NotLocked);
        }
        let requested_at = state
            .recovery_requested_at
            .unwrap_or_else(|| panic_with_error!(e, DuressError::RecoveryNotRequested));

        let unlock_ledger = requested_at.saturating_add(state.recovery_delay_ledgers);
        if e.ledger().sequence() < unlock_ledger {
            panic_with_error!(e, DuressError::TimelockNotElapsed);
        }

        state.locked = false;
        state.recovery_requested_at = None;
        save_state(e, &smart_account, &state);
    }

    /// Read-only view of the account's current duress state.
    pub fn get_state(e: &Env, smart_account: Address) -> DuressState {
        load_active_state(e, &smart_account)
    }
}

#[cfg(test)]
mod test;

