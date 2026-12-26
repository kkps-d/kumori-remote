//! The controller state shared by the wire protocol and platform adapters.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ControllerProfile {
    Xbox360,
    Dualsense,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileReply {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub request_id: String,
    pub profile: Option<ControllerProfile>,
    pub generation: Option<u64>,
    pub error: Option<String>,
}

impl ProfileReply {
    pub fn unavailable(request_id: String, error: String) -> Self {
        Self {
            kind: "gamepadProfile",
            request_id,
            profile: None,
            generation: None,
            error: Some(error),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ControllerState {
    pub buttons: Vec<String>,
    pub left_stick: [f64; 2],
    pub right_stick: [f64; 2],
    pub left_trigger: f64,
    pub right_trigger: f64,
    #[serde(default)]
    pub gyroscope: [f64; 3],
}

impl ControllerState {
    pub fn valid(&self) -> bool {
        const BUTTONS: &[&str] = &[
            "south",
            "east",
            "west",
            "north",
            "dpad_up",
            "dpad_down",
            "dpad_left",
            "dpad_right",
            "left_bumper",
            "right_bumper",
            "left_stick",
            "right_stick",
            "back",
            "start",
            "guide",
        ];
        self.gyroscope
            .iter()
            .all(|value| value.is_finite() && (-1600.0..=1600.0).contains(value))
            && self.buttons.len() <= BUTTONS.len()
            && self
                .buttons
                .iter()
                .all(|button| BUTTONS.contains(&button.as_str()))
            && self
                .buttons
                .iter()
                .enumerate()
                .all(|(i, button)| !self.buttons[..i].contains(button))
            && ![("dpad_up", "dpad_down"), ("dpad_left", "dpad_right")]
                .iter()
                .any(|(a, b)| {
                    self.buttons.iter().any(|v| v == a) && self.buttons.iter().any(|v| v == b)
                })
            && self
                .left_stick
                .iter()
                .chain(self.right_stick.iter())
                .all(|value| value.is_finite() && (-1.0..=1.0).contains(value))
            && [self.left_trigger, self.right_trigger]
                .iter()
                .all(|value| value.is_finite() && (0.0..=1.0).contains(value))
    }
}

#[cfg(target_os = "linux")]
pub use crate::platform::GamepadBridge;

#[cfg(not(target_os = "linux"))]
pub struct GamepadBridge;
#[cfg(not(target_os = "linux"))]
impl GamepadBridge {
    pub fn connect() -> Option<Self> {
        None
    }
    pub fn supported() -> bool {
        false
    }
    pub fn available(&self) -> bool {
        false
    }
    pub fn update(&self, _: Option<ControllerState>) {}
    pub fn reset_source(&self) {}
    pub fn profile(
        &self,
        request_id: String,
        _: Option<ControllerProfile>,
        reply: impl FnOnce(ProfileReply) + Send + 'static,
    ) {
        reply(ProfileReply::unavailable(
            request_id,
            "Controller switching is unavailable".into(),
        ));
    }
    pub fn set_profile_observer(&self, _: impl Fn(ProfileReply) + Send + Sync + 'static) {}
    pub fn stop(&self) {}
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_controller_ranges_buttons_and_opposing_directions() {
        let mut state = ControllerState {
            buttons: vec!["south".into()],
            left_stick: [1.0, -1.0],
            right_stick: [0.0, 0.0],
            left_trigger: 0.5,
            right_trigger: 1.0,
            gyroscope: [0.0; 3],
        };
        assert!(state.valid());
        state.gyroscope = [120.0, -230.0, 47.0];
        assert!(state.valid());
        state.gyroscope[0] = 1600.1;
        assert!(!state.valid());
        state.gyroscope = [0.0; 3];
        state.left_stick[0] = 1.01;
        assert!(!state.valid());
        state.left_stick[0] = 0.0;
        state.buttons = vec!["dpad_left".into(), "dpad_right".into()];
        assert!(!state.valid());
        state.buttons = vec!["south".into(), "south".into()];
        assert!(!state.valid());
        state.buttons = vec!["unknown".into()];
        assert!(!state.valid());
    }
}
