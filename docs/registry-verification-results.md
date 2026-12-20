# Registry verification result — The Witcher 3

Date: 2026-12-19. **AMD/shared-repository acceptance passed.** All 18 automated
checks and all five hardware verification stages passed using isolated candidate
services, disposable Docker+containerd engines, synthetic players and the
existing read-only NFS installation. Same-host AMD and all NVIDIA execution were
outside this run's scope and remain separately pending.

## Candidate

- Base: `1518a65e896fa68eefa9635949ebf7627299cc8a`.
- Branch: `t3/registry-migration-cutover`, including uncommitted review fixes.
- Starting patch SHA-256: `80e2f90375e4df82116ec7e5fdaf8bd9056143e922baaa3d7a4af2d598020ed5`.
- Primary published runtime digest (`D1`):
  `sha256:91465c5f913fcc145146806ac83ebe233d15d819c9bc56386d1d05e9086f8c8f`
  (`linux/amd64`, 4.03 GB, published from the verified local `kumori/witcher3:dev` runtime).
- Changed-digest verification runtime (`D2`):
  `sha256:9decee114fb706270a90d78fe41c014d7c4d402d179bb12be5ba094808cf3d60`
  (`linux/amd64`, derived label bump built and published to the isolated test registry).
- Installation version: `witcher3@initial` (`bin/x64_dx12/witcher3.exe` verified on
  the existing read-only NFSv4.2 export).

No implementation code changed during verification.

## Automated evidence

Full sanitized output and command/exit metadata are retained under
`.local/registry-verification/` in the verification worktree. Go suites ran with
`-count=1`.

| Check                                                          | Result | Output / evidence file                                                                          |
| -------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------- |
| Control protocol suite                                         | Pass   | `ok .../control-protocol`; `control-protocol-tests.log`                                         |
| Node-agent suite                                               | Pass   | Agent, linuxhost, operator and upstream all `ok`; `node-agent-tests.log`                        |
| Repository suite, including copy-only catalog/state conversion | Pass   | `ok .../container-repository/server`; `container-repository-tests.log`                          |
| Front Desk suite                                               | Pass   | Command, server and sqlstore all `ok`; `front-desk-tests.log`                                   |
| Agent and Linux runtime race detector                          | Pass   | Both packages `ok`; `node-agent-race.log`                                                       |
| Go builds for all four modules                                 | Pass   | Exit 0; `*-build.json`; repository used `CGO_ENABLED=0`, `-trimpath`                            |
| Headless client, Front Desk and repository UI builds           | Pass   | TypeScript and Vite exit 0; `headless-build`, `front-desk-ui-build`, `repository-ui-build` logs |
| Front Desk browser fixtures                                    | Pass   | 9 passed, 0 failed; `front-desk-browser.log`                                                    |
| Repository browser fixtures                                    | Pass   | 5 passed, 0 failed; `container-repository-browser.log`                                          |
| Offline publisher rehearsal                                    | Pass   | `Ran 1 test ... OK`; `publishing.log`; Docker stub only                                         |
| Publisher shell syntax                                         | Pass   | Exit 0; `publisher-syntax.json`                                                                 |
| Compose static configuration                                   | Pass   | Exit 0; `compose-static.json`; no daemon connection                                             |
| Patch whitespace                                               | Pass   | Exit 0; `diff-whitespace.json`                                                                  |

## AMD shared-repository hardware evidence

Each isolated local Docker daemon ran with its own dedicated `containerd`
instance, data root and TLS trust bundle (`images=0` verified before cold tests)
without touching host Docker, `/etc/docker`, host iptables or live repository
services.

| Stage | Check | Result | Sanitized evidence |
| ----- | ----- | ------ | ------------------ |
| 1. Access | Publisher upload, separate disposable engine pull & denied node push | Pass | Publisher pushed `D1` to isolated TLS gateway; separate clean engine (`images=0`) pulled `D1` (`linux/amd64`, exit 0); pushing throwaway tag with node credentials failed with `PUT .../manifests/denied-node-push: 401 Unauthorized` |
| 1. Access | Clean game node catalog sync downloads no layers | Pass | Candidate catalog (`migrate-catalog` copy) synced `witcher3@initial` to Front Desk; clean game engine image list remained empty (`''`) |
| 2. First launch | Single Quick launch in Front Desk (`Preparing → Starting → Running`) & image ID match | Pass | Clicked Quick launch once at `16:15:08Z`; registry logged authenticated `HEAD .../manifests/sha256:91465c5f913f... 200` then layer `GET`s; preparation completed at `16:15:20Z` (`startupDeadline = 16:18:20Z`), running at `16:15:23Z`. Resolved local image ID and container `422d7fdeccf8` `.Image` both matched `sha256:91465c5f913fcc145146806ac83ebe233d15d819c9bc56386d1d05e9086f8c8f` |
| 2. First launch | AMD GPU rendering, VA-API encoding, moving video, audio and interactive gameplay | Pass | Container exposed `/dev/dri/card1` + `renderD128`; Vulkan selected `AMD Radeon RX 6650 XT (RADV NAVI23)` (`radv 26.2.4`); streamer validated `vah264enc` (`DMA-BUF/VA-API`); GPU busy reached 88–95% with 2.76 GB VRAM used. WebRTC delivered 1280×720 @ 60 fps (`7.9–9.2 Mbps`, `framesDecoded` `18073 → 18342`) and live audio (`totalSamplesReceived` `15374400 → 15588480`, `audioLevel 0.087`). Interactive input set Master Volume to `87`, started a Fresh Start game in Kaer Morhen, moved Geralt beside the sunlit balcony door and created `QuickSave_53db8_7ea5c800_41a1232.sav` |
| 3. Storage & cache | Read-only NFSv4.2 game mount & writable player volume | Pass | `/opt/witcher3` mounted `nfs4 (ro,vers=4.2)` and rejected writes (`Read-only file system`); `/home/player/.wine-witcher3` mounted `rw` (`drwx------ player:player`, volume `kumori-player-e89db138e750243d89d79c42360b6179`) |
| 3. Storage & cache | Normal Stop, container removal, cached relaunch, live manifest HEAD, zero blob downloads & save/setting reload | Pass | Normal Stop removed container `422d7fdeccf8`. Relaunch skipped `Preparing`, logged one live `HEAD .../manifests/sha256:91465c5f913f... 200` with zero blob `GET`s, and started new container `fdf73b87c05a`. `QuickSave_53db8_7ea5c800_41a1232.sav` SHA-256 (`2815e5df5ec07f743118092f49bda42ab88bf8906c0159df59cd242b0800ecf9`) matched; Settings UI confirmed `Master Volume = 87`; Continue reloaded Geralt at the saved balcony position |
| 3. Storage & cache | Second-player isolation (`synth_b`) | Pass | `synth_b` received distinct player volume `kumori-player-a0bdfe2d430ce35b73260095c5dae359` with empty `gamesaves/` and no `MasterVolume=87` |
| 4. Failures | Scoped test-registry outage with live stream, cached/uncached launch rejection, Stop during outage & recovery | Pass | Stopping only the test TLS gateway left `synth_a`'s WebRTC stream advancing (`framesDecoded 6944 → 7091`, audio `5541120 → 5658720`); cached Play (`synth_b`) was `rejected`; uncached Play failed with `Registry unavailable`; Stop succeeded and removed `fdf73b87c05a`. Restoring the test gateway allowed `synth_b` to launch normally |
| 4. Failures | Denied credentials, missing manifest, bounded disk pressure & preparation timeout | Pass | Bad password failed immediately (`Registry access denied`, 0 containers); nonexistent manifest digest failed immediately (`Runtime image unavailable`, 0 containers); 512 MiB ext4 loopback engine entered `preparing` and failed cleanly (`imagePreparationFailed`, 0 containers); `preparation_timeout_seconds: 1` entered `preparing` and failed cleanly (`preparationTimeout`, 0 containers) |
| 4. Failures | Shared concurrent download, partial Stop & full pull cancellation | Pass | Concurrent `synth_a` + `synth_b` cold launches both entered `preparing`; stopping `synth_a` ended `synth_a` (`stopped`, `createAttempted: false`, 0 containers) while `synth_b` finished `preparing → starting → running` with 1 download of the largest layer (`611 MB`). Stopping both `synth_a` and `synth_b` during `preparing` cancelled the pull cleanly (`imagesRemaining: ''`, 0 containers, neither started) |
| 4. Failures | Agent restart during `Preparing` resumes within original deadline | Pass | Restarting `node-agent` mid-`preparing` preserved the exact persisted deadline (`2026-12-19T17:55:29.067841203Z`), resumed `preparing → starting → running`, and started the 180-second startup timer (`16:58:41Z`) only after preparation completed |
| 4. Failures | Changed digest (`D2`) pulls mapped digest on Play only | Pass | Publishing `D2` to the isolated registry and updating the isolated catalog updated `catalogRevision` without pulling `D2`; Play entered `preparing → starting → running` and launched a container whose image ID matched `D2` (`sha256:9decee11...`) |
| 5. Rollback | Previous-release local-tag launch & retained test save | Pass | Pre-cutover `node-agent` binary launched `witcher3` (`f187e9b05b098bf14ffdb14716fa106b`, container `7829f7b98441`) via local tag `kumori/witcher3:dev`, mounted `synth_a`'s existing player volume `kumori-player-e89db138e750243d89d79c42360b6179`, retained `QuickSave_53db8_7ea5c800_41a1232.sav` (exact SHA-256 match) and `MasterVolume=87`, and stopped cleanly |

## Scope exclusions and cleanup

- **Same-host AMD deployment:** Not executed (excluded by test scope).
- **NVIDIA verification:** Not executed; tracked separately in [registry-nvidia-handoff.md](registry-nvidia-handoff.md).
- **Cleanup verified:** Removed the temporary server rehearsal directory, candidate
  catalog, test registry/gateway containers and isolated server Docker daemon;
  confirmed original server `nfs` (`running`), `repository` (`running healthy`,
  `/healthz` HTTP 200) and `witcher3/initial` installation remained intact.
  Stopped and removed all three local isolated Docker+containerd daemons, the
  512 MiB loopback mount, temporary bridge `kumori-vbr0`, isolated Front Desk and
  synthetic player volumes; confirmed host Docker containers remained running and
  untouched. No push, merge or production deployment occurred.
