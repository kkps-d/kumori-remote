use std::time::Duration;

use sdl3::Error;
use sdl3::pixels::{Color, FColor};
use sdl3::render::{Canvas, FPoint, Vertex};
use sdl3::video::Window;

type Vector = [f32; 3];

struct Rotation {
    scalar: f32,
    vector: Vector,
}

impl Rotation {
    fn from_axis_angle(axis: Vector, radians: f32) -> Self {
        let (sin, cos) = (radians / 2.0).sin_cos();
        Self {
            scalar: cos,
            vector: axis.map(|component| component * sin),
        }
    }

    fn followed_by_local_turn(&self, turn: Self) -> Self {
        let scalar = self.scalar * turn.scalar - dot(self.vector, turn.vector);
        let perpendicular = cross(self.vector, turn.vector);
        let vector: Vector = std::array::from_fn(|i| {
            self.scalar * turn.vector[i] + turn.scalar * self.vector[i] + perpendicular[i]
        });
        let norm = (scalar * scalar + dot(vector, vector)).sqrt();
        Self {
            scalar: scalar / norm,
            vector: vector.map(|component| component / norm),
        }
    }

    fn apply(&self, point: Vector) -> Vector {
        let first = cross(self.vector, point).map(|component| 2.0 * component);
        let second = cross(self.vector, first);
        std::array::from_fn(|i| point[i] + self.scalar * first[i] + second[i])
    }
}

pub struct Gyroscope {
    pub degrees_per_second: Vector,
    orientation: Rotation,
}

impl Default for Gyroscope {
    fn default() -> Self {
        let view = Rotation::from_axis_angle([0.0, 1.0, 0.0], -0.47)
            .followed_by_local_turn(Rotation::from_axis_angle([1.0, 0.0, 0.0], 0.37));
        Self {
            degrees_per_second: [0.0; 3],
            orientation: view,
        }
    }
}

impl Gyroscope {
    pub fn advance(&mut self, elapsed: Duration) {
        let speed = dot(self.degrees_per_second, self.degrees_per_second).sqrt();
        if !speed.is_finite() || speed < 0.5 {
            return;
        }
        let axis = self.degrees_per_second.map(|component| component / speed);
        // Limit integration after a stall. Gyro reports measure speed, not absolute pose.
        let angle = speed.to_radians() * elapsed.as_secs_f32().min(0.05);
        self.orientation = self
            .orientation
            .followed_by_local_turn(Rotation::from_axis_angle(axis, angle));
    }

    pub fn draw_cube(&self, canvas: &mut Canvas<Window>, center: FPoint) -> Result<(), Error> {
        let corners = [
            [-1.0, -1.0, -1.0],
            [1.0, -1.0, -1.0],
            [1.0, 1.0, -1.0],
            [-1.0, 1.0, -1.0],
            [-1.0, -1.0, 1.0],
            [1.0, -1.0, 1.0],
            [1.0, 1.0, 1.0],
            [-1.0, 1.0, 1.0],
        ]
        .map(|point| self.orientation.apply(point));
        let mut faces = [
            ([0, 1, 2, 3], FColor::RGBA(0.34, 0.85, 0.72, 1.0)),
            ([4, 5, 6, 7], FColor::RGBA(0.34, 0.85, 0.72, 1.0)),
            ([0, 1, 5, 4], FColor::RGBA(0.30, 0.67, 0.78, 1.0)),
            ([3, 2, 6, 7], FColor::RGBA(0.30, 0.67, 0.78, 1.0)),
            ([0, 3, 7, 4], FColor::RGBA(0.17, 0.51, 0.57, 1.0)),
            ([1, 2, 6, 5], FColor::RGBA(0.17, 0.51, 0.57, 1.0)),
        ];
        let depth = |face: &[usize; 4]| face.iter().map(|&index| corners[index][2]).sum::<f32>();
        faces.sort_by(|(a, _), (b, _)| depth(a).total_cmp(&depth(b)));
        for (face, color) in faces {
            let vertices = face.map(|index| {
                let [x, y, z] = corners[index];
                let scale = 105.0 / (5.0 - z);
                Vertex {
                    position: FPoint::new(center.x + x * scale, center.y - y * scale),
                    color,
                    tex_coord: FPoint::new(0.0, 0.0),
                }
            });
            canvas.render_geometry(&vertices, None, &[[0_u8, 1, 2], [0, 2, 3]][..])?;
            canvas.set_draw_color(Color::RGB(26, 53, 62));
            let [a, b, c, d] = vertices.map(|vertex| vertex.position);
            canvas.draw_lines(&[a, b, c, d, a][..])?;
        }
        Ok(())
    }
}

fn dot(a: Vector, b: Vector) -> f32 {
    a.into_iter().zip(b).map(|(left, right)| left * right).sum()
}

fn cross([ax, ay, az]: Vector, [bx, by, bz]: Vector) -> Vector {
    [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
}
