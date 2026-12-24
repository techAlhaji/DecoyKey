import React from "react";

export function Skeleton({ width = "100%", height = 16, style = {} }) {
  return (
    <span
      className="skeleton"
      aria-hidden="true"
      style={{ width, height, ...style }}
    />
  );
}
