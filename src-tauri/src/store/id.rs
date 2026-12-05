use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

static LAST_STATE: Mutex<(u64, u16)> = Mutex::new((0, 0));

pub fn now_unix_ms() -> i64 {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    i64::try_from(millis).unwrap_or(i64::MAX)
}

/// Generates an RFC 9562 UUID v7 string with a monotonic sub-millisecond counter
/// so notes created within the same millisecond remain strictly time-ordered.
pub fn new_uuid_v7() -> String {
    let now_ms = u64::try_from(now_unix_ms().max(0)).unwrap_or(0);

    let (ts_ms, seq) = match LAST_STATE.lock() {
        Ok(mut guard) => {
            let (last_ms, last_seq) = *guard;
            let next = if now_ms > last_ms {
                (now_ms, random_u64() as u16 & 0x0FFF)
            } else if last_seq < 0x0FFF {
                (last_ms, last_seq + 1)
            } else {
                (last_ms.saturating_add(1), 0)
            };
            *guard = next;
            next
        }
        Err(poisoned) => {
            let mut guard = poisoned.into_inner();
            let next = (now_ms.max(guard.0.saturating_add(1)), 0);
            *guard = next;
            next
        }
    };

    let rand_tail = random_u64();

    let mut bytes = [0u8; 16];
    // 48-bit big-endian Unix timestamp in milliseconds
    let ts_bytes = ts_ms.to_be_bytes();
    bytes[0..6].copy_from_slice(&ts_bytes[2..8]);

    // Version 7 (0111) + 12-bit monotonic sequence
    bytes[6] = 0x70 | ((seq >> 8) as u8 & 0x0F);
    bytes[7] = (seq & 0xFF) as u8;

    // Variant RFC 4122 (10) + 62 random bits
    let tail_bytes = rand_tail.to_be_bytes();
    bytes[8..16].copy_from_slice(&tail_bytes);
    bytes[8] = (bytes[8] & 0x3F) | 0x80;

    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0],
        bytes[1],
        bytes[2],
        bytes[3],
        bytes[4],
        bytes[5],
        bytes[6],
        bytes[7],
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11],
        bytes[12],
        bytes[13],
        bytes[14],
        bytes[15],
    )
}

fn random_u64() -> u64 {
    // Rust std seeds RandomState once per thread from OS entropy and varies
    // keys afterward, providing fast unique random bits without extra crates.
    let state = RandomState::new();
    let mut hasher = state.build_hasher();
    hasher.write_u64(now_unix_ms() as u64);
    hasher.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_valid_monotonic_uuid_v7() {
        let first = new_uuid_v7();
        let second = new_uuid_v7();

        assert_eq!(first.len(), 36);
        assert_eq!(first.as_bytes()[14], b'7');
        assert!(matches!(first.as_bytes()[19], b'8' | b'9' | b'a' | b'b'));
        assert_ne!(first, second);
        assert!(first < second);
    }
}
