cmake_minimum_required(VERSION 3.24)
project(kumori_gamepad_backend LANGUAGES CXX)

set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(LIBVIRTUALHID_ENABLE_XTEST OFF)
set(LIBVIRTUALHID_ENABLE_OUTPUT_MAPPING OFF)
include(FetchContent)
# Chromium and SDL both recognize the standard wired Xbox 360 identity and slot order.
FetchContent_Declare(libvirtualhid
    GIT_REPOSITORY https://github.com/LizardByte/libvirtualhid.git
    GIT_TAG 4581a58f51b05277616894c364c15404bc9ce9d7
    GIT_SUBMODULES ""
    PATCH_COMMAND git apply "${CMAKE_CURRENT_SOURCE_DIR}/xbox360-wired-layout.patch"
)
FetchContent_MakeAvailable(libvirtualhid)

add_library(kumori_gamepad_backend SHARED gamepad.cpp)
target_compile_features(kumori_gamepad_backend PRIVATE cxx_std_20)
target_compile_options(kumori_gamepad_backend PRIVATE -Wall -Wextra -Wpedantic)
target_link_libraries(kumori_gamepad_backend PRIVATE libvirtualhid::libvirtualhid)
install(TARGETS kumori_gamepad_backend LIBRARY DESTINATION lib)
