# NVIDIA handoff for The Witcher 3

**Partially executed on 2026-12-21.** [NVIDIA gameplay](nvidia-validation.md), [native isolated checks](nvidia-registry-followup.md) and [Witcher same-host embedded gameplay/save reload](nvidia-witcher-samehost.md) passed their documented scopes. Disk-backed create, current-source capture and remaining registered/deployed acceptance stay open. AMD evidence does not substitute for those gates.

## Inputs from the AMD verification run

The selected AMD run covered The Witcher 3 with the existing shared repository
server only and **passed all automated and hardware acceptance checks** (access
isolation, cold `Preparing → Starting → Running` pull, RX 6650 XT RADV/VA-API
interactive gameplay, NFSv4.2 read-only mount, cached relaunch with live
manifest HEAD and zero blob downloads, save and setting reload, second-player
isolation, scoped registry outage, failure/concurrency/restart/changed-digest
checks, and previous-release rollback). See the
[sanitized verification result](registry-verification-results.md) for detailed
evidence.

| Input                            | Actual value or status                                                                                                            |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Base revision                    | `1518a65e896fa68eefa9635949ebf7627299cc8a`                                                                                        |
| Candidate                        | `t3/registry-migration-cutover`, including uncommitted parent review fixes                                                        |
| Starting patch SHA-256           | `80e2f90375e4df82116ec7e5fdaf8bd9056143e922baaa3d7a4af2d598020ed5`                                                                |
| Verified rehearsal digest (`D1`) | `sha256:91465c5f913fcc145146806ac83ebe233d15d819c9bc56386d1d05e9086f8c8f` (`linux/amd64`, isolated rehearsal registry)             |
| Changed-digest check (`D2`)      | `sha256:9decee114fb706270a90d78fe41c014d7c4d402d179bb12be5ba094808cf3d60` (`linux/amd64`, isolated rehearsal registry)             |
| Installation version             | `witcher3@initial` (`bin/x64_dx12/witcher3.exe` verified on existing read-only NFSv4.2 export)                                    |
| Automated checks                 | Four Go module suites/builds, race checks, UI builds, 14 browser tests, offline publication and copy-only migration checks passed |
| AMD/shared repository acceptance | **Passed** (2026-12-19); isolated rehearsal resources cleaned up, live services untouched                                         |
| AMD same-host acceptance         | Not executed; outside the selected run                                                                                            |
| NVIDIA execution and acceptance  | Six games, isolated failure/recovery/standalone rollback, same-host OpenArena and Witcher embedded relay gameplay/new-save reload passed; disk-backed/current-source/registered completeness gates remain open |

For NVIDIA execution, publish the exact candidate runtime (`D1` or a freshly
built production digest) to the target test registry, reuse `witcher3@initial`,
and use fresh synthetic profiles and separate node credentials. Do not substitute
example digests from `software.yaml`.

## NVIDIA operator checklist

1. Prepare an isolated native Linux amd64 node using the [host guide](../node-agent/README.md#prepare-the-host). Record the driver and NVIDIA Container Toolkit versions. Confirm `nvidia-smi` identifies the selected PCI device and CDI exposes it to a disposable container. Resolve missing devices before testing the game.
2. Repeat the [test sequence](registry-verification.md#test-sequence) on both shared and same-host layouts. Replace the AMD DRM checks with NVIDIA device checks. Begin with an empty runtime cache (isolated Docker + dedicated `containerd` store). Do not import a local tag to bypass a failed pull.
3. During actual gameplay correlate the selected GPU with game processes and encoder activity. Record the chosen encoder from streamer logs and capture evidence of video, audio and input. Flag software fallback or an unexpected GPU. Verify save reload and second-player isolation using the same criteria as AMD.
4. Return one row per layout with build, digest, driver, toolkit, GPU, encoder, launch and save results, failure recovery and rollback outcome. Include sanitized evidence and the first failing step for each issue. Mark unavailable equipment or missing artifacts as blocked. Keep NVIDIA acceptance pending until both layouts pass.
