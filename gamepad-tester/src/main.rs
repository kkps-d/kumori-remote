mod display;

use std::env;
use std::io::{self, Write};
use std::time::Duration;

use sdl3::GamepadSubsystem;
use sdl3::event::Event;
use sdl3::gamepad::{Axis, Button as SdlButton, Gamepad, GamepadType};
use sdl3::joystick::JoystickId;
use sdl3::keyboard::Keycode;
use sdl3::sys::render::SDL_LOGICAL_PRESENTATION_LETTERBOX;
use sdl3::video::FullscreenType;
use serde::Serialize;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
enum Button {
    South,
    East,
    West,
    North,
    DpadUp,
    DpadDown,
    DpadLeft,
    DpadRight,
    LeftBumper,
    RightBumper,
    LeftStick,
    RightStick,
}

const BUTTONS: [(SdlButton, Button); 12] = [
    (SdlButton::South, Button::South),
    (SdlButton::East, Button::East),
    (SdlButton::West, Button::West),
    (SdlButton::North, Button::North),
    (SdlButton::DPadUp, Button::DpadUp),
    (SdlButton::DPadDown, Button::DpadDown),
    (SdlButton::DPadLeft, Button::DpadLeft),
    (SdlButton::DPadRight, Button::DpadRight),
    (SdlButton::LeftShoulder, Button::LeftBumper),
    (SdlButton::RightShoulder, Button::RightBumper),
    (SdlButton::LeftStick, Button::LeftStick),
    (SdlButton::RightStick, Button::RightStick),
];

const AXES: [Axis; 6] = [
    Axis::LeftX,
    Axis::LeftY,
    Axis::RightX,
    Axis::RightY,
    Axis::TriggerLeft,
    Axis::TriggerRight,
];

#[derive(Default, Serialize)]
struct PadState {
    buttons: Vec<Button>,
    left_stick: [f32; 2],
    right_stick: [f32; 2],
    left_trigger: f32,
    right_trigger: f32,
}

impl PadState {
    fn read(gamepad: &Gamepad) -> Self {
        let mut state = Self::default();
        for (sdl_button, button) in BUTTONS {
            if gamepad.button(sdl_button) {
                state.buttons.push(button);
            }
        }
        for axis in AXES {
            state.set_axis(axis, gamepad.axis(axis));
        }
        state
    }

    fn set_axis(&mut self, axis: Axis, value: i16) -> bool {
        let value = if value < 0 {
            f32::from(value) / 32768.0
        } else {
            f32::from(value) / 32767.0
        };
        let (current, next) = match axis {
            Axis::LeftX => (&mut self.left_stick[0], value),
            Axis::LeftY => (&mut self.left_stick[1], value),
            Axis::RightX => (&mut self.right_stick[0], value),
            Axis::RightY => (&mut self.right_stick[1], value),
            Axis::TriggerLeft => (&mut self.left_trigger, value.max(0.0)),
            Axis::TriggerRight => (&mut self.right_trigger, value.max(0.0)),
        };
        if *current == next {
            return false;
        }
        *current = next;
        true
    }

    fn set_button(&mut self, sdl_button: SdlButton, pressed: bool) -> bool {
        let Some((_, button)) = BUTTONS
            .iter()
            .find(|(candidate, _)| *candidate == sdl_button)
        else {
            return false;
        };
        match (self.buttons.binary_search(button), pressed) {
            (Ok(index), false) => {
                self.buttons.remove(index);
            }
            (Err(index), true) => self.buttons.insert(index, *button),
            _ => return false,
        }
        true
    }
}

struct Controller {
    // Keeps the OS controller open for SDL to deliver its events.
    _gamepad: Gamepad,
    id: JoystickId,
    name: String,
    kind: GamepadType,
    state: PadState,
}

impl Controller {
    fn open_first(gamepads: &GamepadSubsystem) -> Option<Self> {
        gamepads.gamepads().ok()?.into_iter().find_map(|id| {
            let gamepad = gamepads.open(id).ok()?;
            let name = gamepad.name().unwrap_or_else(|| "Gamepad".into());
            let kind = gamepad.r#type();
            let state = PadState::read(&gamepad);
            Some(Self {
                _gamepad: gamepad,
                id,
                name,
                kind,
                state,
            })
        })
    }

    fn profile(&self) -> &'static str {
        match self.kind {
            GamepadType::Xbox360 => "xbox360",
            GamepadType::XboxOne => "xbox_one",
            GamepadType::PS5 => "dualsense",
            _ => "standard",
        }
    }
}

#[derive(Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
enum Observation<'a> {
    Ready { fullscreen: bool },
    Connected { profile: &'a str, name: &'a str },
    State { state: &'a PadState },
    Disconnected,
}

fn log(output: &mut Option<io::StdoutLock<'_>>, observation: Observation<'_>) -> io::Result<()> {
    if let Some(output) = output {
        serde_json::to_writer(&mut *output, &observation)?;
        writeln!(output)?;
        output.flush()?;
    }
    Ok(())
}

fn connected(output: &mut Option<io::StdoutLock<'_>>, controller: &Controller) -> io::Result<()> {
    log(
        output,
        Observation::Connected {
            profile: controller.profile(),
            name: &controller.name,
        },
    )?;
    log(
        output,
        Observation::State {
            state: &controller.state,
        },
    )
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = env::args().skip(1).collect();
    let usage = "Usage: gamepad-tester [--log-events]\nPress Esc to exit the fullscreen tester.";
    let log_events = match args.as_slice() {
        [] => false,
        [arg] if arg == "--log-events" => true,
        [arg] if arg == "--help" => {
            println!("{usage}");
            return Ok(());
        }
        _ => return Err(usage.into()),
    };
    let mut output = log_events.then(|| io::stdout().lock());
    sdl3::hint::set("SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS", "1");
    let sdl = sdl3::init()?;
    let video = sdl.video()?;
    let gamepads = sdl.gamepad()?;
    let mut events = sdl.event_pump()?;
    let mut window = video.window("Gamepad tester", 1280, 720).build()?;
    // Gamescope's XWayland window manager applies fullscreen after the window is mapped.
    window.set_fullscreen(true)?;
    window.sync();
    let mut canvas = window.into_canvas();
    canvas.set_logical_size(
        display::WIDTH,
        display::HEIGHT,
        SDL_LOGICAL_PRESENTATION_LETTERBOX,
    )?;
    let mut fullscreen = canvas.window().fullscreen_state() != FullscreenType::Off;
    log(&mut output, Observation::Ready { fullscreen })?;

    let mut controller = Controller::open_first(&gamepads);
    if let Some(controller) = &controller {
        connected(&mut output, controller)?;
    }
    let mut redraw = true;
    'running: loop {
        for event in events.poll_iter() {
            match event {
                Event::Quit { .. }
                | Event::KeyDown {
                    keycode: Some(Keycode::Escape),
                    ..
                } => break 'running,
                Event::Window { .. } => {
                    let current = canvas.window().fullscreen_state() != FullscreenType::Off;
                    if current != fullscreen {
                        fullscreen = current;
                        log(&mut output, Observation::Ready { fullscreen })?;
                    }
                    redraw = true;
                }
                Event::GamepadAdded { .. } if controller.is_none() => {
                    controller = Controller::open_first(&gamepads);
                    if let Some(controller) = &controller {
                        connected(&mut output, controller)?;
                        redraw = true;
                    }
                }
                Event::GamepadRemoved { which, .. }
                    if controller.as_ref().is_some_and(|pad| pad.id == which) =>
                {
                    log(&mut output, Observation::Disconnected)?;
                    controller = Controller::open_first(&gamepads);
                    if let Some(controller) = &controller {
                        connected(&mut output, controller)?;
                    }
                    redraw = true;
                }
                _ => {
                    if let Some(controller) = &mut controller {
                        let changed = match event {
                            Event::GamepadAxisMotion {
                                which, axis, value, ..
                            } if controller.id == which => controller.state.set_axis(axis, value),
                            Event::GamepadButtonDown { which, button, .. }
                                if controller.id == which =>
                            {
                                controller.state.set_button(button, true)
                            }
                            Event::GamepadButtonUp { which, button, .. }
                                if controller.id == which =>
                            {
                                controller.state.set_button(button, false)
                            }
                            _ => false,
                        };
                        if changed {
                            log(
                                &mut output,
                                Observation::State {
                                    state: &controller.state,
                                },
                            )?;
                            redraw = true;
                        }
                    }
                }
            }
        }
        if redraw {
            display::render(&mut canvas, controller.as_ref())?;
            redraw = false;
        }
        std::thread::sleep(Duration::from_millis(8));
    }
    Ok(())
}
