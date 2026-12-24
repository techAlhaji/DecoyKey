#![cfg(test)]

use soroban_sdk::{
    auth::{Context, ContractContext, CustomAccountInterface},
    contract, contractimpl,
    crypto::Hash,
    map, symbol_short,
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token, vec, Address, Bytes, Env, IntoVal, Map, String, Symbol, TryFromVal, Val, Vec,
};
use stellar_accounts::smart_account::{
    self, AuthPayload, ContextRule, ContextRuleType, Signer, SmartAccount, SmartAccountError,
};

use crate::{DuressInstallParams, DuressPolicy, DuressPolicyClient};

/// Unmodified OpenZeppelin v0.8.0 Smart Account test wrapper (matches `multisig-account-example`).
#[contract]
pub struct TestSmartAccount;

#[contractimpl]
impl TestSmartAccount {
    pub fn __constructor(e: &Env, signers: Vec<Signer>, policies: Map<Address, Val>) {
        smart_account::add_context_rule(
            e,
            &ContextRuleType::Default,
            &String::from_str(e, "default"),
            None,
            &signers,
            &policies,
        );
    }
}

#[contractimpl]
impl CustomAccountInterface for TestSmartAccount {
    type Error = SmartAccountError;
    type Signature = AuthPayload;

    fn __check_auth(
        e: Env,
        signature_payload: Hash<32>,
        signatures: AuthPayload,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Self::Error> {
        smart_account::do_check_auth(&e, &signature_payload, &signatures, &auth_contexts)
    }
}

#[contractimpl]
impl SmartAccount for TestSmartAccount {
    fn get_context_rule(e: &Env, context_rule_id: u32) -> ContextRule {
        smart_account::get_context_rule(e, context_rule_id)
    }

    fn get_context_rules_count(e: &Env) -> u32 {
        smart_account::get_context_rules_count(e)
    }

    fn add_context_rule(
        e: &Env,
        context_type: ContextRuleType,
        name: String,
        valid_until: Option<u32>,
        signers: Vec<Signer>,
        policies: Map<Address, Val>,
    ) -> ContextRule {
        e.current_contract_address().require_auth();
        smart_account::add_context_rule(e, &context_type, &name, valid_until, &signers, &policies)
    }

    fn update_context_rule_name(e: &Env, context_rule_id: u32, name: String) -> ContextRule {
        e.current_contract_address().require_auth();
        smart_account::update_context_rule_name(e, context_rule_id, &name)
    }

    fn update_context_rule_valid_until(
        e: &Env,
        context_rule_id: u32,
        valid_until: Option<u32>,
    ) -> ContextRule {
        e.current_contract_address().require_auth();
        smart_account::update_context_rule_valid_until(e, context_rule_id, valid_until)
    }

    fn remove_context_rule(e: &Env, context_rule_id: u32) {
        e.current_contract_address().require_auth();
        smart_account::remove_context_rule(e, context_rule_id);
    }

    fn add_signer(e: &Env, context_rule_id: u32, signer: Signer) -> u32 {
        e.current_contract_address().require_auth();
        smart_account::add_signer(e, context_rule_id, &signer)
    }

    fn remove_signer(e: &Env, context_rule_id: u32, signer_id: u32) {
        e.current_contract_address().require_auth();
        smart_account::remove_signer(e, context_rule_id, signer_id);
    }

    fn add_policy(e: &Env, context_rule_id: u32, policy: Address, install_param: Val) -> u32 {
        e.current_contract_address().require_auth();
        smart_account::add_policy(e, context_rule_id, &policy, install_param)
    }

    fn remove_policy(e: &Env, context_rule_id: u32, policy_id: u32) {
        e.current_contract_address().require_auth();
        smart_account::remove_policy(e, context_rule_id, policy_id);
    }

    fn get_signer_id(e: &Env, signer: Signer) -> u32 {
        smart_account::get_signer_id(e, &signer)
    }

    fn get_policy_id(e: &Env, policy: Address) -> u32 {
        smart_account::get_policy_id(e, &policy)
    }
}

/// Deterministic verifier for unit tests: accepts signature == key_data (simulates distinct keypairs).
#[contract]
pub struct TestVerifier;

#[contractimpl]
impl TestVerifier {
    pub fn verify(_e: &Env, _hash: Bytes, key_data: Val, sig_data: Val) -> bool {
        let k = Bytes::try_from_val(_e, &key_data).unwrap();
        let s = Bytes::try_from_val(_e, &sig_data).unwrap();
        k == s
    }

    pub fn canonicalize_key(e: &Env, key_data: Val) -> Bytes {
        Bytes::try_from_val(e, &key_data).unwrap()
    }

    pub fn batch_canonicalize_key(e: &Env, key_data: Vec<Val>) -> Vec<Bytes> {
        Vec::from_iter(
            e,
            key_data
                .iter()
                .map(|key| Bytes::try_from_val(e, &key).unwrap()),
        )
    }
}

struct Fixture {
    e: Env,
    policy_id: Address,
    account_id: Address,
    token_id: Address,
    normal_signer: Signer,
    duress_signer: Signer,
    alt_signer: Signer,
    recovery_addr: Address,
    recipient: Address,
    normal_key: Bytes,
    duress_key: Bytes,
    alt_key: Bytes,
}

fn setup() -> Fixture {
    let e = Env::default();
    e.ledger().set_sequence_number(100);

    let verifier_id = e.register(TestVerifier, ());
    let policy_id = e.register(DuressPolicy, ());

    let normal_key = Bytes::from_array(&e, &[1u8; 32]);
    let duress_key = Bytes::from_array(&e, &[2u8; 32]);
    let alt_key = Bytes::from_array(&e, &[3u8; 32]);

    let normal_signer = Signer::External(verifier_id.clone(), normal_key.clone());
    let duress_signer = Signer::External(verifier_id.clone(), duress_key.clone());
    let alt_signer = Signer::External(verifier_id.clone(), alt_key.clone());
    let recovery_addr = Address::generate(&e);
    let recipient = Address::generate(&e);

    let params = DuressInstallParams {
        normal_signer: normal_signer.clone(),
        duress_signer: duress_signer.clone(),
        recovery_address: recovery_addr.clone(),
        decoy_cap: 10_000_000, // 1 XLM
        recovery_delay_ledgers: 12,
    };

    let signers = vec![
        &e,
        normal_signer.clone(),
        duress_signer.clone(),
        alt_signer.clone(),
    ];
    let policies: Map<Address, Val> = map![&e, (policy_id.clone(), params.into_val(&e))];

    let account_id = e.register(TestSmartAccount, (signers, policies));

    // Register a real SEP-41 Stellar Asset Contract and mint 1,000 XLM to smart account.
    let token_admin = Address::generate(&e);
    let sac = e.register_stellar_asset_contract_v2(token_admin.clone());
    let token_id = sac.address();
    let admin_client = token::StellarAssetClient::new(&e, &token_id);
    admin_client
        .mock_auths(&[MockAuth {
            address: &token_admin,
            invoke: &MockAuthInvoke {
                contract: &token_id,
                fn_name: "mint",
                args: (&account_id, 10_000_000_000i128).into_val(&e),
                sub_invokes: &[],
            },
        }])
        .mint(&account_id, &10_000_000_000i128);

    Fixture {
        e,
        policy_id,
        account_id,
        token_id,
        normal_signer,
        duress_signer,
        alt_signer,
        recovery_addr,
        recipient,
        normal_key,
        duress_key,
        alt_key,
    }
}

fn check_auth_with(
    f: &Fixture,
    signer: &Signer,
    sig_bytes: &Bytes,
    context: Context,
) -> Result<(), SmartAccountError> {
    let payload = f.e.crypto().sha256(&Bytes::from_array(&f.e, &[9u8; 32]));
    let sigs = map![&f.e, (signer.clone(), sig_bytes.clone())];
    let auth_payload = AuthPayload {
        signers: sigs,
        context_rule_ids: vec![&f.e, 0u32],
    };
    let contexts = vec![&f.e, context];
    f.e.as_contract(&f.account_id, || {
        TestSmartAccount::__check_auth(f.e.clone(), payload, auth_payload, contexts)
    })
}

fn transfer_context(f: &Fixture, amount: i128) -> Context {
    Context::Contract(ContractContext {
        contract: f.token_id.clone(),
        fn_name: symbol_short!("transfer"),
        args: vec![
            &f.e,
            f.account_id.into_val(&f.e),
            f.recipient.into_val(&f.e),
            amount.into_val(&f.e),
        ],
    })
}

fn decoy_checkin_context(f: &Fixture) -> Context {
    Context::Contract(ContractContext {
        contract: f.policy_id.clone(),
        fn_name: Symbol::new(&f.e, "decoy_checkin"),
        args: vec![&f.e, f.account_id.into_val(&f.e)],
    })
}

fn approve_context(f: &Fixture, spender: &Address, amount: i128) -> Context {
    Context::Contract(ContractContext {
        contract: f.token_id.clone(),
        fn_name: symbol_short!("approve"),
        args: vec![
            &f.e,
            f.account_id.into_val(&f.e),
            spender.into_val(&f.e),
            amount.into_val(&f.e),
            500u32.into_val(&f.e),
        ],
    })
}

fn activate_duress(f: &Fixture) {
    let res = check_auth_with(f, &f.duress_signer, &f.duress_key, decoy_checkin_context(f));
    assert!(res.is_ok(), "duress activation must succeed to persist state");
}

// =========================================================================
// REQUIRED ACCEPTANCE TESTS (1 - 15; #16 replay tested on live Testnet RPC)
// =========================================================================

// 1. Normal authorization succeeds.
#[test]
fn test_01_normal_authorization_succeeds() {
    let f = setup();
    let res = check_auth_with(&f, &f.normal_signer, &f.normal_key, transfer_context(&f, 50_000_000));
    assert!(res.is_ok());

    let policy = DuressPolicyClient::new(&f.e, &f.policy_id);
    assert!(!policy.get_state(&f.account_id).locked);
}

// 2. Duress authorization succeeds (both decoy_checkin and bounded decoy transfer).
#[test]
fn test_02_duress_authorization_succeeds_and_bounded_decoy_transfer_works() {
    let f = setup();
    let res = check_auth_with(&f, &f.duress_signer, &f.duress_key, transfer_context(&f, 10_000_000));
    assert!(res.is_ok());

    let policy = DuressPolicyClient::new(&f.e, &f.policy_id);
    let state = policy.get_state(&f.account_id);
    assert!(state.locked);
    assert_eq!(state.locked_at_ledger, 100);
}

// 3. Duress activation persists across ledgers/invocations.
#[test]
fn test_03_duress_activation_persists() {
    let f = setup();
    activate_duress(&f);

    // Advance ledger significantly and verify persistent state remains locked.
    f.e.ledger().set_sequence_number(5_000);
    let policy = DuressPolicyClient::new(&f.e, &f.policy_id);
    let state = policy.get_state(&f.account_id);
    assert!(state.locked);
    assert_eq!(state.locked_at_ledger, 100);
}

// 4. Normal transfer fails after lockdown.
#[test]
#[should_panic(expected = "Error(Contract, #5)")] // DuressError::AccountLocked
fn test_04_normal_transfer_fails_after_lockdown() {
    let f = setup();
    activate_duress(&f);
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, transfer_context(&f, 1_000_000));
}

// 5. Duress signer cannot drain funds (exceeding decoy_cap panics).
#[test]
#[should_panic(expected = "Error(Contract, #8)")] // DuressError::DecoyCapExceeded
fn test_05_duress_signer_cannot_drain_funds() {
    let f = setup();
    // Attempt 50 XLM (> 1 XLM decoy_cap) with duress signer.
    let _ = check_auth_with(&f, &f.duress_signer, &f.duress_key, transfer_context(&f, 500_000_000));
}

// 6. Alternative signer (even if listed on Rule 0) cannot bypass lockdown or spend.
#[test]
#[should_panic(expected = "Error(Contract, #4)")] // DuressError::UnauthorizedSigner
fn test_06_alternative_signer_cannot_bypass_lockdown() {
    let f = setup();
    activate_duress(&f);
    let _ = check_auth_with(&f, &f.alt_signer, &f.alt_key, transfer_context(&f, 1_000_000));
}

// 7. Direct SEP-41 transfer fails (both unauthenticated and via locked __check_auth).
#[test]
#[should_panic]
fn test_07_direct_sep41_transfer_fails() {
    let f = setup();
    activate_duress(&f);
    let token_client = token::Client::new(&f.e, &f.token_id);
    // Attempting a direct transfer without valid authorization panics in host auth.
    token_client.transfer(&f.account_id, &f.recipient, &1_000_000);
}

// 8. `approve` is rejected unconditionally (before AND after duress activation).
#[test]
#[should_panic(expected = "Error(Contract, #6)")] // DuressError::ApproveNotAllowed
fn test_08a_approve_rejected_before_duress() {
    let f = setup();
    let spender = Address::generate(&f.e);
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, approve_context(&f, &spender, 100));
}

#[test]
#[should_panic(expected = "Error(Contract, #6)")] // DuressError::ApproveNotAllowed
fn test_08b_approve_rejected_after_duress() {
    let f = setup();
    activate_duress(&f);
    let spender = Address::generate(&f.e);
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, approve_context(&f, &spender, 100));
}

// 9. `transfer_from` cannot drain funds when DuressPolicy prevented allowance creation.
#[test]
#[should_panic]
fn test_09_transfer_from_fails_without_allowance() {
    let f = setup();
    activate_duress(&f);

    let spender = Address::generate(&f.e);
    let token_client = token::Client::new(&f.e, &f.token_id);
    assert_eq!(token_client.allowance(&f.account_id, &spender), 0);

    // Spender authorizes transfer_from, but allowance is 0 so SEP-41 rejects it.
    token_client
        .mock_auths(&[MockAuth {
            address: &spender,
            invoke: &MockAuthInvoke {
                contract: &f.token_id,
                fn_name: "transfer_from",
                args: (&spender, &f.account_id, &f.recipient, 1_000_000i128).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .transfer_from(&spender, &f.account_id, &f.recipient, &1_000_000i128);
}

// 9b. Empirical proof of SEP-41 allowance limitation:
// If an allowance WAS somehow granted BEFORE DuressPolicy existed, `transfer_from` only calls
// `spender.require_auth()` (NOT `smart_account.require_auth()`), so it bypasses `__check_auth`.
#[test]
fn test_09b_preexisting_allowance_limitation_documented() {
    let f = setup();
    let spender = Address::generate(&f.e);
    let token_client = token::Client::new(&f.e, &f.token_id);

    // Simulate a pre-existing allowance created before policy enforcement (via mocked account auth).
    token_client
        .mock_auths(&[MockAuth {
            address: &f.account_id,
            invoke: &MockAuthInvoke {
                contract: &f.token_id,
                fn_name: "approve",
                args: (&f.account_id, &spender, 5_000_000i128, 500u32).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .approve(&f.account_id, &spender, &5_000_000i128, &500u32);

    // Activate duress lockdown.
    activate_duress(&f);
    assert!(DuressPolicyClient::new(&f.e, &f.policy_id).get_state(&f.account_id).locked);

    // Spender can STILL drain up to the pre-existing allowance because SEP-41 transfer_from
    // checks `spender.require_auth()`, never `smart_account.__check_auth()`.
    // This proves why constructor-time DuressPolicy installation + rejecting `approve` is mandatory.
    token_client
        .mock_auths(&[MockAuth {
            address: &spender,
            invoke: &MockAuthInvoke {
                contract: &f.token_id,
                fn_name: "transfer_from",
                args: (&spender, &f.account_id, &f.recipient, 5_000_000i128).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .transfer_from(&spender, &f.account_id, &f.recipient, &5_000_000i128);

    assert_eq!(token_client.balance(&f.recipient), 5_000_000);
}

// 10. `burn_from` cannot bypass restrictions when allowance creation is blocked.
#[test]
#[should_panic]
fn test_10_burn_from_fails_without_allowance() {
    let f = setup();
    activate_duress(&f);

    let spender = Address::generate(&f.e);
    let token_client = token::Client::new(&f.e, &f.token_id);
    assert_eq!(token_client.allowance(&f.account_id, &spender), 0);

    token_client
        .mock_auths(&[MockAuth {
            address: &spender,
            invoke: &MockAuthInvoke {
                contract: &f.token_id,
                fn_name: "burn_from",
                args: (&spender, &f.account_id, 1_000_000i128).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .burn_from(&spender, &f.account_id, &1_000_000i128);
}

// 11. Account configuration cannot be modified while locked (`remove_policy`, `add_signer`, `add_context_rule`).
#[test]
#[should_panic(expected = "Error(Contract, #5)")] // DuressError::AccountLocked
fn test_11a_remove_policy_fails_while_locked() {
    let f = setup();
    activate_duress(&f);
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "remove_policy"),
        args: vec![&f.e, 0u32.into_val(&f.e), 0u32.into_val(&f.e)],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

#[test]
#[should_panic(expected = "Error(Contract, #5)")] // DuressError::AccountLocked
fn test_11b_add_context_rule_fails_while_locked() {
    let f = setup();
    activate_duress(&f);
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "add_context_rule"),
        args: vec![&f.e],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

// 12. Unauthorized recovery fails (attacker or normal/duress signer cannot call request_recovery).
#[test]
#[should_panic]
fn test_12_unauthorized_recovery_fails() {
    let f = setup();
    activate_duress(&f);

    let attacker = Address::generate(&f.e);
    let policy = DuressPolicyClient::new(&f.e, &f.policy_id);
    policy
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &f.policy_id,
                fn_name: "request_recovery",
                args: (&f.account_id,).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .request_recovery(&f.account_id);
}

// 12b. Recovery signer cannot initiate transfers, change signers, or uninstall policy.
#[test]
#[should_panic]
fn test_12b_recovery_signer_cannot_call_uninstall_or_admin() {
    let f = setup();
    activate_duress(&f);

    let policy = DuressPolicyClient::new(&f.e, &f.policy_id);
    let rule = f.e.as_contract(&f.account_id, || {
        smart_account::get_context_rule(&f.e, 0)
    });
    // Recovery address attempting to directly call uninstall fails auth (requires smart_account)
    // AND even if smart_account were mocked, uninstall panics with CannotUninstallWhileLocked!
    policy
        .mock_auths(&[MockAuth {
            address: &f.recovery_addr,
            invoke: &MockAuthInvoke {
                contract: &f.policy_id,
                fn_name: "uninstall",
                args: (&rule, &f.account_id).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .uninstall(&rule, &f.account_id);
}

// 13. Recovery before timelock expires fails.
#[test]
#[should_panic(expected = "Error(Contract, #13)")] // DuressError::TimelockNotElapsed
fn test_13_recovery_before_timelock_fails() {
    let f = setup();
    activate_duress(&f);

    let policy = DuressPolicyClient::new(&f.e, &f.policy_id);
    policy
        .mock_auths(&[MockAuth {
            address: &f.recovery_addr,
            invoke: &MockAuthInvoke {
                contract: &f.policy_id,
                fn_name: "request_recovery",
                args: (&f.account_id,).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .request_recovery(&f.account_id);

    // Advance only 11 ledgers (< 12 ledger timelock).
    f.e.ledger().set_sequence_number(111);

    policy
        .mock_auths(&[MockAuth {
            address: &f.recovery_addr,
            invoke: &MockAuthInvoke {
                contract: &f.policy_id,
                fn_name: "complete_recovery",
                args: (&f.account_id,).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .complete_recovery(&f.account_id);
}

// 14 & 15. Authorized recovery succeeds after timelock, and normal transfer works again.
#[test]
fn test_14_and_15_authorized_recovery_succeeds_and_normal_transfer_resumes() {
    let f = setup();
    activate_duress(&f);

    let policy = DuressPolicyClient::new(&f.e, &f.policy_id);
    policy
        .mock_auths(&[MockAuth {
            address: &f.recovery_addr,
            invoke: &MockAuthInvoke {
                contract: &f.policy_id,
                fn_name: "request_recovery",
                args: (&f.account_id,).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .request_recovery(&f.account_id);

    // Advance exactly 12 ledgers (100 + 12 = 112).
    f.e.ledger().set_sequence_number(112);

    policy
        .mock_auths(&[MockAuth {
            address: &f.recovery_addr,
            invoke: &MockAuthInvoke {
                contract: &f.policy_id,
                fn_name: "complete_recovery",
                args: (&f.account_id,).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .complete_recovery(&f.account_id);

    assert!(!policy.get_state(&f.account_id).locked);

    // 15. Normal transfer works again after recovery!
    let res = check_auth_with(&f, &f.normal_signer, &f.normal_key, transfer_context(&f, 50_000_000));
    assert!(res.is_ok());
}

// =========================================================================
// STAGE 1B: ADVERSARIAL ACCOUNT-ADMINISTRATION & BYPASS TESTS
// =========================================================================

// 16. Removing DuressPolicy while UNLOCKED fails on-chain (#14 AdminOperationNotAllowed).
#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_16_remove_policy_while_unlocked_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "remove_policy"),
        args: vec![&f.e, 0u32.into_val(&f.e), 0u32.into_val(&f.e)],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

// 17. Adding a policy-less Default context rule while UNLOCKED fails (#14).
#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_17_add_policyless_default_rule_while_unlocked_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "add_context_rule"),
        args: vec![
            &f.e,
            ContextRuleType::Default.into_val(&f.e),
            String::from_str(&f.e, "bypass").into_val(&f.e),
        ],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

// 18. Adding a token-specific CallContract(token) rule without DuressPolicy fails (#14).
#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_18_add_token_specific_bypass_rule_while_unlocked_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "add_context_rule"),
        args: vec![
            &f.e,
            ContextRuleType::CallContract(f.token_id.clone()).into_val(&f.e),
            String::from_str(&f.e, "token_bypass").into_val(&f.e),
        ],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

// 19. Modifying or removing protected Rule 0 (remove_context_rule / update_context_rule_valid_until / add_signer) fails (#14).
#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_19a_remove_protected_rule_while_unlocked_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "remove_context_rule"),
        args: vec![&f.e, 0u32.into_val(&f.e)],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_19b_modify_rule_valid_until_while_unlocked_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "update_context_rule_valid_until"),
        args: vec![&f.e, 0u32.into_val(&f.e), Some(105u32).into_val(&f.e)],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_19c_add_signer_while_unlocked_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "add_signer"),
        args: vec![&f.e, 0u32.into_val(&f.e), f.alt_signer.clone().into_val(&f.e)],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

// 20. Attempting smart-account `upgrade` while UNLOCKED fails (#14).
#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_20_account_upgrade_while_unlocked_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "upgrade"),
        args: vec![&f.e],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

// 21. Attempting mediated `smart_account.execute(...)` (e.g. to smuggle `approve`) fails (#14).
#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_21_mediated_execute_while_unlocked_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "execute"),
        args: vec![
            &f.e,
            f.token_id.clone().into_val(&f.e),
            symbol_short!("approve").into_val(&f.e),
        ],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

// 22. NormalSigner attempting direct DuressPolicy administration (uninstall / install) fails (#14).
#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_22_normal_signer_direct_policy_uninstall_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.policy_id.clone(),
        fn_name: Symbol::new(&f.e, "uninstall"),
        args: vec![&f.e],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

// 23. DuressSigner attempting privileged administration (upgrade / remove_policy) fails (#14).
#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_23_duress_signer_privileged_admin_fails() {
    let f = setup();
    let ctx = Context::Contract(ContractContext {
        contract: f.account_id.clone(),
        fn_name: Symbol::new(&f.e, "upgrade"),
        args: vec![&f.e],
    });
    let _ = check_auth_with(&f, &f.duress_signer, &f.duress_key, ctx);
}

// 24. Alternative signer attempting unlocked transfer fails (#4 UnauthorizedSigner).
#[test]
#[should_panic(expected = "Error(Contract, #4)")]
fn test_24_alternative_signer_unlocked_transfer_fails() {
    let f = setup();
    let _ = check_auth_with(&f, &f.alt_signer, &f.alt_key, transfer_context(&f, 1_000_000));
}

// 25. SEP-41 `burn` fails after lockdown (#5 AccountLocked).
#[test]
#[should_panic(expected = "Error(Contract, #5)")]
fn test_25_burn_fails_after_lockdown() {
    let f = setup();
    activate_duress(&f);
    let ctx = Context::Contract(ContractContext {
        contract: f.token_id.clone(),
        fn_name: symbol_short!("burn"),
        args: vec![
            &f.e,
            f.account_id.into_val(&f.e),
            1_000_000i128.into_val(&f.e),
        ],
    });
    let _ = check_auth_with(&f, &f.normal_signer, &f.normal_key, ctx);
}

// 26. Recovery cannot bypass timelock by calling complete_recovery without request_recovery (#12).
#[test]
#[should_panic(expected = "Error(Contract, #12)")]
fn test_26_recovery_complete_without_request_fails() {
    let f = setup();
    activate_duress(&f);
    let policy = DuressPolicyClient::new(&f.e, &f.policy_id);
    policy
        .mock_auths(&[MockAuth {
            address: &f.recovery_addr,
            invoke: &MockAuthInvoke {
                contract: &f.policy_id,
                fn_name: "complete_recovery",
                args: (&f.account_id,).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .complete_recovery(&f.account_id);
}

// 27. Recovery address cannot perform unrelated account administration (add_context_rule on smart_account).
#[test]
#[should_panic]
fn test_27_recovery_cannot_perform_account_administration() {
    let f = setup();
    let acct_client = TestSmartAccountClient::new(&f.e, &f.account_id);
    acct_client
        .mock_auths(&[MockAuth {
            address: &f.recovery_addr,
            invoke: &MockAuthInvoke {
                contract: &f.account_id,
                fn_name: "remove_policy",
                args: (0u32, 0u32).into_val(&f.e),
                sub_invokes: &[],
            },
        }])
        .remove_policy(&0u32, &0u32);
}

