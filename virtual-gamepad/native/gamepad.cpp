#include <libvirtualhid/libvirtualhid.hpp>

#include <array>
#include <cstdint>
#include <cstdio>
#include <exception>
#include <filesystem>
#include <format>
#include <fstream>
#include <memory>
#include <random>
#include <string>
#include <utility>

namespace {

struct Pad {
    std::unique_ptr<lvh::Runtime> runtime;
    std::unique_ptr<lvh::Gamepad> gamepad;
    std::string dualsense_address;
};

using Button = lvh::GamepadButton;

// Same order as Rust's Button enum. Face buttons are named by position in the API.
constexpr std::array buttons{
    Button::a,
    Button::b,
    Button::x,
    Button::y,
    Button::dpad_up,
    Button::dpad_down,
    Button::dpad_left,
    Button::dpad_right,
    Button::left_shoulder,
    Button::right_shoulder,
    Button::left_stick,
    Button::right_stick,
    Button::back,
    Button::start,
    Button::guide,
};

bool belongs_to_dualsense(const lvh::DeviceNode &node, const std::string &address) {
    const auto device_class = node.kind == lvh::DeviceNodeKind::hidraw ? "hidraw" : "input";
    const auto entry = std::filesystem::path{"/sys/class"} / device_class /
                       std::filesystem::path{node.path}.filename();
    std::error_code error;
    auto path = std::filesystem::canonical(entry, error);
    const auto expected = "HID_UNIQ=" + address;
    // DualSense devices all use Sony's standard product name. Match the HID
    // ancestor to avoid exposing input nodes belonging to another controller.
    while (!path.empty() && path != "/sys" && path != path.root_path()) {
        std::ifstream uevent{path / "uevent"};
        for (std::string line; std::getline(uevent, line);) {
            if (line == expected) {
                return true;
            }
        }
        path = path.parent_path();
    }
    return false;
}

} // namespace

extern "C" {

Pad *kumori_gamepad_open(bool dualsense, char *error, std::size_t size) noexcept {
    try {
        lvh::RuntimeOptions options;
        options.backend = lvh::BackendKind::platform_default;
        auto runtime = lvh::Runtime::create(options);
        std::random_device random;
        lvh::CreateGamepadOptions device;
        std::string dualsense_address;
        if (dualsense) {
            device.profile = lvh::profiles::dualsense();
            dualsense_address =
                std::format("02:{:02x}:{:02x}:{:02x}:{:02x}:{:02x}", random() & 0xff,
                            random() & 0xff, random() & 0xff, random() & 0xff, random() & 0xff);
            device.metadata.stable_id = dualsense_address;
        } else {
            device.profile = lvh::profiles::xbox_360();
            // The uinput backend looks up its evdev node by name.
            device.profile.name +=
                " [" + std::to_string(random()) + "-" + std::to_string(random()) + "]";
        }
        auto created = runtime->create_gamepad(device);
        if (!created) {
            std::snprintf(error, size, "%s", created.status.message().c_str());
            return nullptr;
        }
        return new Pad{std::move(runtime), std::move(created.gamepad),
                       std::move(dualsense_address)};
    } catch (const std::exception &exception) {
        std::snprintf(error, size, "%s", exception.what());
        return nullptr;
    }
}

bool kumori_gamepad_submit(Pad *pad, std::uint16_t pressed, const float *axes, char *error,
                           std::size_t size) noexcept {
    try {
        lvh::GamepadState state;
        for (std::size_t index = 0; index < buttons.size(); ++index) {
            state.buttons.set(buttons[index], (pressed & (1U << index)) != 0);
        }
        // SDL and the browser use positive Y down, while libvirtualhid uses up.
        state.left_stick = {axes[0], -axes[1]};
        state.right_stick = {axes[2], -axes[3]};
        state.left_trigger = axes[4];
        state.right_trigger = axes[5];
        if (!pad->dualsense_address.empty()) {
            state.gyroscope = lvh::Vector3{axes[6], axes[7], axes[8]};
        }
        auto status = pad->gamepad->submit(state);
        if (!status.ok()) {
            std::snprintf(error, size, "%s", status.message().c_str());
            return false;
        }
        return true;
    } catch (const std::exception &exception) {
        std::snprintf(error, size, "%s", exception.what());
        return false;
    }
}

bool kumori_gamepad_nodes(Pad *pad, char *paths, std::size_t size) noexcept {
    try {
        std::string output;
        for (const auto &node : pad->gamepad->device_nodes()) {
            if (node.kind != lvh::DeviceNodeKind::input_event &&
                node.kind != lvh::DeviceNodeKind::joystick &&
                node.kind != lvh::DeviceNodeKind::hidraw) {
                continue;
            }
            if (!pad->dualsense_address.empty() &&
                !belongs_to_dualsense(node, pad->dualsense_address)) {
                continue;
            }
            output += node.path + '\n';
        }
        return output.size() < size && std::snprintf(paths, size, "%s", output.c_str()) >= 0;
    } catch (const std::exception &) {
        return false;
    }
}

void kumori_gamepad_close(Pad *pad) noexcept { delete pad; }

} // extern "C"
