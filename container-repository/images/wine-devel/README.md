# Wine-devel runtime

The Witcher 3 and Cyberpunk 2077 share this 64-bit WineHQ base. Build it after
the streamer image and before either game image:

```sh
docker build -t kumori/wine-devel:dev container-repository/images/wine-devel
```

Both launchers run `prepare-wine-prefix` before starting their supervised,
persistent Wine server. A Wine client must initialize the prefix first: starting
the server directly on an empty prefix can leave Windows services unregistered.
Preparation updates the existing prefix and reinstalls WineBus from Wine's own
INF if an interrupted initialization left its service missing. Player files are
retained, and game-specific initialization markers remain until setup finishes.

With `KUMORI_VIRTUAL_GAMEPAD=1`, preparation sets WineBus `DisableUdevd=1` before
restarting the server. Wine then discovers published private `/dev` nodes through
inotify. This is required for native DualSense HID discovery; SDL's udev hints
alone do not configure Wine's native backend. Host `/dev` and udev state remain
outside the container. With the flag unset or set to `0`, preparation resets
`DisableUdevd=0`, including prefixes previously used with virtual controllers.

Run the failure and cancellation regressions locally without Wine:

```sh
python3 container-repository/images/wine-devel/test_bootstrap.py
```

Run the real prefix regression without a display, game files or input devices:

```sh
docker run --rm --network none --user 1000:1000 --entrypoint bash \
  --mount type=bind,src="$PWD/container-repository/images/wine-devel/test-prefix.sh",dst=/tmp/test-prefix.sh,readonly \
  kumori/wine-devel:dev /tmp/test-prefix.sh
```

This checks fresh initialization, controller-service registration, save retention,
discovery opt-in/opt-out and repair of the previous startup ordering. Live profile
changes still require device-enabled, per-game acceptance through Front Desk.
