//! Vendor-neutral reusable hardware & OS control modules.
//!
//! Designed as a drop-in shared layer compatible with both `SCAR COMMAND`
//! and `A16 Command`. Every module exposes `pub fn is_available() -> bool`
//! and self-contained `serde` DTOs with vendor gates isolated inside each module.

pub mod amd_gpu;

pub mod keyboard_ctl;
pub mod net_stabilize;
pub mod power_options;
pub mod msi_keyboard;
pub mod razer_mouse;
