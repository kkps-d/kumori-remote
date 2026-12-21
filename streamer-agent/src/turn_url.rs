use std::net::SocketAddrV4;

/// The game-service contract allows one UDP TURN endpoint with escaped credentials.
pub fn validate(value: &str) -> Result<(), &'static str> {
    let invalid = "TURN must use turn://escaped-user:escaped-password@IPv4:port";
    let authority = value.strip_prefix("turn://").ok_or(invalid)?;
    let (credentials, endpoint) = authority.split_once('@').ok_or(invalid)?;
    let (user, password) = credentials.split_once(':').ok_or(invalid)?;
    fn escaped(value: &str) -> bool {
        if value.is_empty() {
            return false;
        }
        let mut bytes = value.bytes();
        while let Some(byte) = bytes.next() {
            if byte == b'%' {
                if !bytes.next().is_some_and(|b| b.is_ascii_hexdigit())
                    || !bytes.next().is_some_and(|b| b.is_ascii_hexdigit())
                {
                    return false;
                }
            } else if !byte.is_ascii_alphanumeric() && !b"-._~+=".contains(&byte) {
                return false;
            }
        }
        true
    }
    if !escaped(user) || !escaped(password) {
        return Err(invalid);
    }
    let address = endpoint.parse::<SocketAddrV4>().map_err(|_| invalid)?;
    if address.port() == 0 {
        return Err(invalid);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn permits_only_contract_turn_endpoints() {
        for url in [
            "turn://user:pass@127.0.0.1:3478",
            "turn://123%3Auser:a%2Bb%2F%3D@192.0.2.1:3478",
            "turn://1797831817%3Aabc123:+H36h%2FD8Gvk91qAUTu30WCAxgg4=@192.0.2.1:3478",
        ] {
            assert!(super::validate(url).is_ok());
        }
        for url in [
            "stun://192.0.2.1:3478",
            "turn://u:p@example.com:3478",
            "turn://u:p@127.0.0.1:3478?transport=tcp",
            "turn://u:p@[::1]:3478",
            "turn://u:p@127.0.0.1:0",
            "turn://u:%GG@127.0.0.1:3478",
            "turn://u:p@127.0.0.1:3478/path",
        ] {
            assert!(super::validate(url).is_err(), "{url}");
        }
    }
}
