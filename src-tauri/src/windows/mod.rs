// Main window, quit coordination, float-on-top mode, and sticky windows.

use std::collections::HashSet;
use std::sync::Mutex;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuitAction {
    /// Proceed with exiting the process immediately.
    AllowExit,
    /// Prevent exit for now; emit `app:will-quit` and wait for windows (up to 1 s).
    WaitForWindows,
    /// A quit flush is already running; keep preventing exit until it completes.
    AlreadyInProgress,
}

#[derive(Default)]
struct QuitState {
    quitting: bool,
    allow_exit: bool,
    pending_windows: HashSet<String>,
}

/// Coordinates graceful app quit so every open window can flush pending edits
/// before the process exits.
#[derive(Default)]
pub struct QuitCoordinator {
    state: Mutex<QuitState>,
}

impl QuitCoordinator {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn begin_quit<I, S>(&self, window_labels: I) -> QuitAction
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };

        if state.allow_exit {
            return QuitAction::AllowExit;
        }
        if state.quitting {
            return QuitAction::AlreadyInProgress;
        }

        let labels: HashSet<String> = window_labels.into_iter().map(Into::into).collect();
        if labels.is_empty() {
            state.allow_exit = true;
            return QuitAction::AllowExit;
        }

        state.quitting = true;
        state.pending_windows = labels;
        QuitAction::WaitForWindows
    }

    /// Marks `label` as flushed. Returns `true` when every pending window is
    /// ready and the caller should trigger `app.exit(0)`.
    pub fn mark_window_ready(&self, label: &str) -> bool {
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };

        if !state.quitting || state.allow_exit {
            return false;
        }

        state.pending_windows.remove(label);
        if state.pending_windows.is_empty() {
            state.allow_exit = true;
            return true;
        }
        false
    }

    /// Forces exit after the quit timeout expires. Returns `true` if the app
    /// has not already been allowed to exit.
    pub fn force_allow_exit(&self) -> bool {
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };

        if state.quitting && !state.allow_exit {
            state.allow_exit = true;
            state.pending_windows.clear();
            return true;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_for_all_windows_before_allowing_exit() {
        let coordinator = QuitCoordinator::new();

        assert_eq!(
            coordinator.begin_quit(["main", "sticky-1"]),
            QuitAction::WaitForWindows
        );
        assert_eq!(
            coordinator.begin_quit(["main", "sticky-1"]),
            QuitAction::AlreadyInProgress
        );

        assert!(!coordinator.mark_window_ready("main"));
        assert!(coordinator.mark_window_ready("sticky-1"));

        // Subsequent ExitRequested fired by app.exit(0) must be allowed through.
        assert_eq!(coordinator.begin_quit(["main"]), QuitAction::AllowExit);
        // Timeout firing after clean completion is a no-op.
        assert!(!coordinator.force_allow_exit());
    }

    #[test]
    fn allows_immediate_exit_when_no_windows_are_open() {
        let coordinator = QuitCoordinator::new();
        assert_eq!(
            coordinator.begin_quit(Vec::<String>::new()),
            QuitAction::AllowExit
        );
    }

    #[test]
    fn timeout_forces_exit_if_window_never_answers() {
        let coordinator = QuitCoordinator::new();
        assert_eq!(coordinator.begin_quit(["main"]), QuitAction::WaitForWindows);
        assert!(coordinator.force_allow_exit());
        assert!(!coordinator.force_allow_exit());
        assert_eq!(coordinator.begin_quit(["main"]), QuitAction::AllowExit);
    }
}
