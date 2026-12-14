# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Added the opt-in `hideMatterDuplicatesInUi` platform option to manage Config UI X's Matter row filter while leaving Matter registration active.
- Added an RGB-only light accessory for Tuya LED strips and pool lights with packed H/S/V or JSON color datapoints.
- Added Matter on/off exposure for the RGB-only light accessory.

### Changed

- Apply Homebridge UI custom service types to compatible device controls so configured outlets and lights use the matching HomeKit service types.
- Replaced semantic-release with a manually dispatched GitHub release workflow that uses `CHANGELOG.md` for release notes.
- Reorganized the TypeScript source by domain and the tests into domain-specific folders, while expanding accessory and platform coverage.
- Simplified the README and updated contribution guidance to match the current documentation and scripts.

### Fixed

- Expose temperature and humidity readings on separate Matter sensor endpoints, preventing humidity updates from targeting an unsupported temperature-sensor cluster.

### Removed

- Removed the VitePress site and build setup, the obsolete configuration examples page, and unused public assets. Documentation remains available as Markdown in the repository.

## [2.1.2] - 2026-12-07

### Added

- Same-named on/off controls from individual `Switch` buttons, including saved Homebridge UI custom names, are exposed as one HomeKit control with state relayed across the group.
- Duplicate `Switch` button services are removed from their physical accessory when represented by a grouped control; unrelated buttons on that switch remain available.
- Disabled devices, plugin-hidden gateways, and Homebridge UI-hidden devices are excluded from relay groups. `excludeFromRelayGroups` provides a manual override when UI layout data is unavailable.
- Homebridge UI layout changes refresh relay group membership automatically without a Homebridge restart.

### Changed

- Keep only matching on/off controls combined as one HomeKit/Matter control; keep all non-matching devices independent.
- Serialize Matter accessory registration and cleanup to reduce startup resource-lock contention.
- Keep same-named `Switch` devices on separate Matter accessories, without creating a multi-endpoint accessory.
- Apply saved Homebridge UI custom names to `Outlet` devices as well as `SimpleLight` devices and individual `Switch` buttons.
- Persist configured accessory and primary/button service names to Homebridge's cached HomeKit accessories immediately, before the first device-state update.
- Documented multi-switch name-to-DP mapping and the difference between automatic light grouping and `linkedSwitchGroups`.

### Fixed

- Handle Tuya 3.4 state-query rejection replies as unavailable-state responses instead of malformed packets, without logging their raw encrypted frames.
- Normalize power datapoints before updating HomeKit `On` characteristics so missing or non-boolean values do not reach HomeKit.
- Prevent linked relay updates from echoing between devices when Tuya reports boolean power values in different formats. Skip commands for devices already in the requested state and pause a group temporarily after rapid repeated changes.
- Treat empty cached-state events as initialization so the first real button action is relayed.

## [2.1.1] - 2026-12-06

### Added

- Grouped same-named `SimpleLight` devices as one accessory.
- Added per-device Matter hiding and automatic Matter grouping for same-named `Switch` devices. Set `disableSameNameSwitchMerging` to `true` to keep them separate.
- Added `hideFromHome` to keep a device connected while excluding it from Apple Home and Matter.

## [2.1.0] - 2026-11-24

### Added

- Added Matter exposure for supported Tuya LAN devices, including dimmers, tunable-white lights, multi-outlet and multi-switch devices, fans, fan lights, sensors, and wireless switches.
- Added Matter gesture events for wireless switches and state updates for individual endpoints.

### Changed

- Improved Matter accessory restoration and lifecycle handling, including cleanup of stale cached accessories.
- Log unsupported Matter device types while keeping those devices available in HomeKit.
- Changed release automation to use manual dispatch and changelog-based release notes.
- Pinned the Vite override to `^6.4.4`.

### Fixed

- Corrected the package license metadata to match the GPLv3 license text.
- Corrected Matter contact sensor state mapping.

## [2.0.1] - 2026-11-24

### Changed

- Published the package to npm and refined build, release, and CI workflows.
- Added automated dependency updates for npm packages and GitHub Actions.
- Added Codecov coverage uploads to the unit test workflow.

## [2.0.0] - 2026-11-24

### Added

- Initial release of the Homebridge Tuya Local plugin for controlling Tuya devices over the LAN.
- Added Tuya LAN protocol support for versions 3.1, 3.3, and 3.4, with UDP device discovery.
- Added HomeKit accessory support for the documented device types.
