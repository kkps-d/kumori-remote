fn main() {
    println!("cargo:rerun-if-env-changed=KUMORI_GAMEPAD_LIB_DIR");
    if let Ok(directory) = std::env::var("KUMORI_GAMEPAD_LIB_DIR") {
        println!("cargo:rustc-link-search=native={directory}");
    }
    println!("cargo:rustc-link-lib=dylib=kumori_gamepad_backend");
}
