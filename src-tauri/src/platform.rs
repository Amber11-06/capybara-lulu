//! 与操作系统交互的小工具：系统空闲时间、全局光标位置、显示器工作区。

#[cfg(windows)]
mod windows_impl {
    use std::mem::size_of;
    use windows_sys::Win32::Foundation::{POINT, RECT};
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, SystemParametersInfoW, SPI_GETWORKAREA,
    };

    pub fn idle_seconds() -> i64 {
        unsafe {
            let mut info = LASTINPUTINFO {
                cbSize: size_of::<LASTINPUTINFO>() as u32,
                dwTime: 0,
            };
            if GetLastInputInfo(&mut info) == 0 {
                return 0;
            }
            let now = GetTickCount();
            let elapsed_ms = now.wrapping_sub(info.dwTime);
            (elapsed_ms as i64) / 1000
        }
    }

    pub fn cursor_position() -> Option<(f64, f64)> {
        unsafe {
            let mut point = POINT { x: 0, y: 0 };
            if GetCursorPos(&mut point) == 0 {
                return None;
            }
            Some((point.x as f64, point.y as f64))
        }
    }

    /// 主显示器工作区（不含任务栏），物理像素。
    pub fn work_area() -> Option<(i32, i32, i32, i32)> {
        unsafe {
            let mut rect = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            if SystemParametersInfoW(
                SPI_GETWORKAREA,
                0,
                &mut rect as *mut RECT as *mut core::ffi::c_void,
                0,
            ) == 0
            {
                return None;
            }
            Some((rect.left, rect.top, rect.right, rect.bottom))
        }
    }
}

#[cfg(windows)]
pub use windows_impl::{cursor_position, idle_seconds, work_area};

#[cfg(not(windows))]
pub fn idle_seconds() -> i64 {
    0
}

#[cfg(not(windows))]
pub fn cursor_position() -> Option<(f64, f64)> {
    None
}

#[cfg(not(windows))]
pub fn work_area() -> Option<(i32, i32, i32, i32)> {
    None
}
