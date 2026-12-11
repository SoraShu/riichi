//! Image normalization and YOLO11 box decoding for a dedicated browser worker.
use std::cell::RefCell;

const SIDE: usize = 640;
const ANCHORS: usize = 8400;
const CLASSES: usize = 38;
const PLANE: usize = SIDE * SIDE;

#[derive(Default)]
struct Frame {
    width: usize,
    height: usize,
    rgba: Vec<u8>,
    input: Vec<f32>,
    output: Vec<f32>,
    boxes: Vec<f32>,
}
thread_local! { static FRAME: RefCell<Frame> = RefCell::default(); }

#[derive(Clone, Copy)]
struct Letterbox {
    width: usize,
    height: usize,
    left: usize,
    top: usize,
}
impl Letterbox {
    fn new(w: usize, h: usize) -> Self {
        let scale = SIDE as f64 / w.max(h) as f64;
        let width = ((w as f64 * scale).round() as usize).max(1);
        let height = ((h as f64 * scale).round() as usize).max(1);
        Self {
            width,
            height,
            left: (SIDE - width) / 2,
            top: (SIDE - height) / 2,
        }
    }
}

// Each pointer is used immediately by the worker. Separate buffers avoid aliases
// between the incoming RGBA image, model input, predictions and accepted boxes.
#[unsafe(no_mangle)]
pub extern "C" fn vision_pixels(width: usize, height: usize) -> *mut u8 {
    if width == 0 || height == 0 || width.max(height) > 2048 {
        return std::ptr::null_mut();
    }
    FRAME.with_borrow_mut(|f| {
        f.width = width;
        f.height = height;
        f.rgba.resize(width * height * 4, 0);
        f.rgba.as_mut_ptr()
    })
}

fn sample_axis(dest: usize, source_size: usize, target_size: usize) -> (usize, usize, f32) {
    let coord = ((dest as f32 + 0.5) * source_size as f32 / target_size as f32 - 0.5)
        .clamp(0.0, (source_size - 1) as f32);
    let first = coord as usize;
    (
        first,
        (first + 1).min(source_size - 1),
        coord - first as f32,
    )
}

#[unsafe(no_mangle)]
pub extern "C" fn vision_input() -> *const f32 {
    FRAME.with_borrow_mut(|f| {
        let pad = Letterbox::new(f.width, f.height);
        f.input.resize(3 * PLANE, 0.0);
        f.input.fill(114.0 / 255.0);
        let columns: Vec<_> = (0..pad.width)
            .map(|x| sample_axis(x, f.width, pad.width))
            .collect();
        for y in 0..pad.height {
            let (a, b, dy) = sample_axis(y, f.height, pad.height);
            for (x, &(c, d, dx)) in columns.iter().enumerate() {
                for channel in 0..3 {
                    let pixel = |row, col| f.rgba[(row * f.width + col) * 4 + channel] as f32;
                    let upper = pixel(a, c) * (1.0 - dx) + pixel(a, d) * dx;
                    let lower = pixel(b, c) * (1.0 - dx) + pixel(b, d) * dx;
                    f.input[channel * PLANE + (pad.top + y) * SIDE + pad.left + x] =
                        (upper * (1.0 - dy) + lower * dy) / 255.0;
                }
            }
        }
        f.input.as_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn vision_predictions() -> *mut f32 {
    FRAME.with_borrow_mut(|f| {
        f.output.resize((4 + CLASSES) * ANCHORS, 0.0);
        f.output.as_mut_ptr()
    })
}

#[derive(Clone, Copy)]
struct Hit {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    class: usize,
    score: f32,
}

fn iou(a: Hit, b: Hit) -> f32 {
    let w = ((a.x + a.w).min(b.x + b.w) - a.x.max(b.x)).max(0.0);
    let h = ((a.y + a.h).min(b.y + b.h) - a.y.max(b.y)).max(0.0);
    let intersection = w * h;
    intersection / (a.w * a.h + b.w * b.h - intersection)
}

fn decode(output: &[f32], pad: Letterbox) -> Vec<Hit> {
    let mut candidates = Vec::new();
    for i in 0..ANCHORS {
        let at = |channel: usize| output[channel * ANCHORS + i];
        let mut class = 0;
        let mut score = 0.0;
        for c in 0..CLASSES {
            let p = at(4 + c);
            if p > score {
                score = p;
                class = c;
            }
        }
        if score < 0.25 {
            continue;
        }
        let x = |v: f32| ((v - pad.left as f32) / pad.width as f32).clamp(0.0, 1.0);
        let y = |v: f32| ((v - pad.top as f32) / pad.height as f32).clamp(0.0, 1.0);
        let left = x(at(0) - at(2) / 2.0);
        let top = y(at(1) - at(3) / 2.0);
        let w = x(at(0) + at(2) / 2.0) - left;
        let h = y(at(1) + at(3) / 2.0) - top;
        if w > 0.0 && h > 0.0 {
            candidates.push(Hit {
                x: left,
                y: top,
                w,
                h,
                class,
                score,
            });
        }
    }
    candidates.sort_by(|a, b| b.score.total_cmp(&a.score));
    let mut kept = Vec::new();
    for hit in candidates {
        if kept.iter().all(|&other| iou(hit, other) < 0.5) {
            kept.push(hit);
            if kept.len() == 300 {
                break;
            }
        }
    }
    // Row by row, using the topmost tile's center to distinguish staggered rows.
    kept.sort_by(|a, b| (a.y + a.h / 2.0).total_cmp(&(b.y + b.h / 2.0)));
    let mut rows = Vec::with_capacity(kept.len());
    while let Some(first) = kept.first() {
        let cutoff = first.y + first.h;
        let end = kept
            .partition_point(|hit| hit.y + hit.h / 2.0 <= cutoff)
            .max(1);
        let mut row: Vec<_> = kept.drain(..end).collect();
        row.sort_by(|a, b| a.x.total_cmp(&b.x));
        rows.extend(row);
    }
    rows
}
#[unsafe(no_mangle)]
pub extern "C" fn vision_decode() -> usize {
    FRAME.with_borrow_mut(|f| {
        let hits = decode(&f.output, Letterbox::new(f.width, f.height));
        f.boxes.clear();
        for h in &hits {
            f.boxes
                .extend([h.x, h.y, h.w, h.h, h.class as f32, h.score]);
        }
        hits.len()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn vision_boxes() -> *const f32 {
    FRAME.with_borrow(|f| f.boxes.as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn letterbox_nms_and_reading_order() {
        let mut tensor = vec![0.0; (4 + CLASSES) * ANCHORS];
        for (i, x, c, p) in [
            (0, 400.0, 1, 0.95),
            (1, 401.0, 3, 0.8),
            (2, 100.0, 35, 0.6),
            (3, 200.0, 2, 0.1),
        ] {
            for (k, v) in [(0, x), (1, 320.0), (2, 40.0), (3, 120.0), (4 + c, p)] {
                tensor[k * ANCHORS + i] = v;
            }
        }
        let hits = decode(&tensor, Letterbox::new(1280, 320));
        assert_eq!(hits.iter().map(|h| h.class).collect::<Vec<_>>(), [35, 1]);
        assert!((hits[0].y - 0.125).abs() < 0.0001);
    }
}
