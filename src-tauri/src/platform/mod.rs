use std::fmt;
use std::path::Path;
use std::str::FromStr;

use serde::{Deserialize, Serialize};
use tauri::WebviewWindow;

#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "windows")]
mod windows;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GlassStrength {
    Off,
    Light,
    Medium,
    Heavy,
}

impl fmt::Display for GlassStrength {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let label = match self {
            Self::Off => "off",
            Self::Light => "light",
            Self::Medium => "medium",
            Self::Heavy => "heavy",
        };
        f.write_str(label)
    }
}

impl FromStr for GlassStrength {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value.trim().to_ascii_lowercase().as_str() {
            "off" => Ok(Self::Off),
            "light" => Ok(Self::Light),
            "medium" => Ok(Self::Medium),
            "heavy" => Ok(Self::Heavy),
            other => Err(format!(
                "Invalid glass strength '{other}'; expected one of: off, light, medium, heavy"
            )),
        }
    }
}

pub fn apply_glass(window: &WebviewWindow, strength: GlassStrength) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::apply_glass(window, strength)
    }

    #[cfg(target_os = "windows")]
    {
        windows::apply_glass(window, strength)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (window, strength);
        Err("Native glass is only supported on macOS and Windows".to_string())
    }
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::open_folder(path)
    }

    #[cfg(target_os = "windows")]
    {
        windows::open_folder(path)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = path;
        Err("Opening folders is only supported on macOS and Windows".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_glass_strength_case_insensitively() {
        assert_eq!("off".parse::<GlassStrength>(), Ok(GlassStrength::Off));
        assert_eq!("Light".parse::<GlassStrength>(), Ok(GlassStrength::Light));
        assert_eq!(
            "  MEDIUM ".parse::<GlassStrength>(),
            Ok(GlassStrength::Medium)
        );
        assert_eq!("HEAVY".parse::<GlassStrength>(), Ok(GlassStrength::Heavy));
    }

    #[test]
    fn rejects_unknown_glass_strength() {
        let err = "ultra".parse::<GlassStrength>().unwrap_err();
        assert!(err.contains("ultra"));
    }

    #[test]
    fn round_trips_display_and_parse() {
        for strength in [
            GlassStrength::Off,
            GlassStrength::Light,
            GlassStrength::Medium,
            GlassStrength::Heavy,
        ] {
            assert_eq!(strength.to_string().parse::<GlassStrength>(), Ok(strength));
        }
    }
}
