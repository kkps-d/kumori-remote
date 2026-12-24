use sdl3::Error;
use sdl3::gamepad::GamepadType;
use sdl3::pixels::Color;
use sdl3::render::{Canvas, FPoint, FRect};
use sdl3::video::Window;

use crate::{Button, Controller, PadState};

pub const WIDTH: u32 = 640;
pub const HEIGHT: u32 = 360;

const BACKGROUND: Color = Color::RGB(16, 22, 29);
const SURFACE: Color = Color::RGB(25, 35, 45);
const CONTROL: Color = Color::RGB(37, 53, 65);
const BORDER: Color = Color::RGB(73, 94, 107);
const TEXT: Color = Color::RGB(238, 247, 250);
const MUTED: Color = Color::RGB(168, 190, 201);
const ACTIVE: Color = Color::RGB(94, 230, 198);

pub fn render(canvas: &mut Canvas<Window>, controller: Option<&Controller>) -> Result<(), Error> {
    canvas.set_draw_color(BACKGROUND);
    canvas.clear();
    canvas.set_scale(2.0, 2.0)?;
    text(canvas, 12.0, 11.0, "GAMEPAD TESTER", TEXT)?;
    canvas.set_scale(1.0, 1.0)?;

    let neutral = PadState::default();
    let (state, dualsense) = if let Some(pad) = controller {
        text(canvas, 24.0, 45.0, &pad.name, ACTIVE)?;
        (&pad.state, pad.kind == GamepadType::PS5)
    } else {
        text(canvas, 24.0, 45.0, "Waiting for a controller", MUTED)?;
        (&neutral, false)
    };
    let held = |button| state.buttons.contains(&button);

    fill(canvas, FRect::new(24.0, 69.0, 290.0, 250.0), SURFACE)?;
    fill(canvas, FRect::new(326.0, 69.0, 290.0, 250.0), SURFACE)?;
    let (left_bumper, right_bumper, left_trigger, right_trigger) = if dualsense {
        ("L1", "R1", "L2", "R2")
    } else {
        ("LB", "RB", "LT", "RT")
    };
    tile(canvas, 40.0, 85.0, left_bumper, held(Button::LeftBumper))?;
    tile(canvas, 342.0, 85.0, right_bumper, held(Button::RightBumper))?;
    trigger(canvas, 102.0, left_trigger, state.left_trigger)?;
    trigger(canvas, 404.0, right_trigger, state.right_trigger)?;

    text(canvas, 40.0, 138.0, "D-PAD", MUTED)?;
    text(canvas, 342.0, 138.0, "FACE BUTTONS", MUTED)?;
    let cross = [(43.0, 156.0), (0.0, 188.0), (86.0, 188.0), (43.0, 220.0)];
    let directions = [
        Button::DpadUp,
        Button::DpadLeft,
        Button::DpadRight,
        Button::DpadDown,
    ];
    let faces = [Button::North, Button::West, Button::East, Button::South];
    let face_labels = if dualsense {
        ["TRI", "SQ", "O", "X"]
    } else {
        ["Y", "X", "B", "A"]
    };
    for (index, (x, y)) in cross.into_iter().enumerate() {
        tile(
            canvas,
            40.0 + x,
            y,
            ["^", "<", ">", "v"][index],
            held(directions[index]),
        )?;
        tile(canvas, 342.0 + x, y, face_labels[index], held(faces[index]))?;
    }

    stick(
        canvas,
        192.0,
        "LEFT STICK",
        state.left_stick,
        held(Button::LeftStick),
    )?;
    stick(
        canvas,
        494.0,
        "RIGHT STICK",
        state.right_stick,
        held(Button::RightStick),
    )?;
    text(canvas, 24.0, 335.0, "ESC  Exit", MUTED)?;
    canvas.present();
    Ok(())
}

fn text(
    canvas: &mut Canvas<Window>,
    x: f32,
    y: f32,
    label: &str,
    color: Color,
) -> Result<(), Error> {
    canvas.set_draw_color(color);
    canvas.draw_debug_text(label, FPoint::new(x, y))
}

fn fill(canvas: &mut Canvas<Window>, rect: FRect, color: Color) -> Result<(), Error> {
    canvas.set_draw_color(color);
    canvas.fill_rect(rect)
}

fn tile(
    canvas: &mut Canvas<Window>,
    x: f32,
    y: f32,
    label: &str,
    pressed: bool,
) -> Result<(), Error> {
    fill(
        canvas,
        FRect::new(x, y, 40.0, 28.0),
        if pressed { ACTIVE } else { CONTROL },
    )?;
    let inset = (40.0 - 8.0 * label.len() as f32) / 2.0;
    text(
        canvas,
        x + inset,
        y + 10.0,
        label,
        if pressed { BACKGROUND } else { TEXT },
    )
}

fn trigger(canvas: &mut Canvas<Window>, x: f32, label: &str, value: f32) -> Result<(), Error> {
    text(
        canvas,
        x,
        87.0,
        &format!("{label}  {:>3.0}%", value * 100.0),
        TEXT,
    )?;
    fill(canvas, FRect::new(x, 102.0, 194.0, 9.0), CONTROL)?;
    if value > 0.0 {
        fill(canvas, FRect::new(x, 102.0, 194.0 * value, 9.0), ACTIVE)?;
    }
    Ok(())
}

fn stick(
    canvas: &mut Canvas<Window>,
    x: f32,
    label: &str,
    [horizontal, vertical]: [f32; 2],
    pressed: bool,
) -> Result<(), Error> {
    text(canvas, x, 138.0, label, MUTED)?;
    fill(canvas, FRect::new(x, 156.0, 104.0, 104.0), CONTROL)?;
    let center = FPoint::new(x + 52.0, 208.0);
    canvas.set_draw_color(BORDER);
    canvas.draw_line(FPoint::new(x, center.y), FPoint::new(x + 104.0, center.y))?;
    canvas.draw_line(FPoint::new(center.x, 156.0), FPoint::new(center.x, 260.0))?;
    let marker = FRect::new(
        center.x + horizontal * 46.0 - 6.0,
        center.y + vertical * 46.0 - 6.0,
        12.0,
        12.0,
    );
    fill(canvas, marker, if pressed { TEXT } else { ACTIVE })?;
    text(canvas, x, 271.0, &format!("X {horizontal:+.2}"), TEXT)?;
    text(canvas, x, 285.0, &format!("Y {vertical:+.2}"), TEXT)?;
    if pressed {
        text(canvas, x, 299.0, "PRESSED", ACTIVE)?;
    }
    Ok(())
}
