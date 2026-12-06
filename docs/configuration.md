# Configuration

Add the plugin to the `platforms` array in your Homebridge `config.json`.

## Minimal Example

```json
{
  "platforms": [
    {
      "platform": "TuyaLocalPlatform",
      "devices": [
        {
          "name": "Hallway Light",
          "type": "SimpleLight",
          "id": "xxxxxxxxxxxxxxxxxxxx",
          "key": "REPLACE_WITH_LOCAL_KEY"
        }
      ]
    }
  ]
}
```

## Device Parameters

| Parameter        | Required | Description                                                           |
| ---------------- | -------- | --------------------------------------------------------------------- |
| `name`           | Yes      | Friendly name shown in HomeKit                                        |
| `type`           | Yes      | Device type identifier (see [Supported Device Types](./device-types)) |
| `id`             | Yes      | Tuya Device ID                                                        |
| `key`            | Yes      | Local Key for LAN communication                                       |
| `ip`             | No       | Static IP address (skips auto-discovery when `version` is also set)   |
| `manufacturer`   | No       | Manufacturer name shown in HomeKit                                    |
| `model`          | No       | Model name shown in HomeKit                                           |
| `version`        | No       | Tuya protocol version (`3.1`, `3.3`, `3.4`, or `3.5`)                 |
| `disabled`       | No       | Skip this device and remove it from HomeKit, keeping its config       |
| `hideFromHome`   | No       | Do not publish to Apple Home or Matter; keep the device connected     |
| `hideFromMatter` | No       | Keep the device in Homebridge, but do not publish it to Matter        |

Accessories marked hidden in the Homebridge UI layout are omitted from Apple Home and Matter
when the platform starts. Use `hideFromHome: true` to explicitly keep a device connected to the
plugin but omit it from both Apple Home and Matter. Use `hideFromMatter: true` when the device
should remain in Apple Home but not be exposed through Matter.

Each configured device is exposed as an independent accessory, even when multiple devices or
switch buttons have the same name. The plugin does not relay on/off changes between devices.
You can group accessories manually in Apple Home.

::: tip
The `type` value is case-insensitive. `"SimpleLight"`, `"simplelight"`, and `"SIMPLELIGHT"` all work.
:::

::: tip Skipping discovery
A device configured with **both** `ip` and `version` is connected immediately, and is left out
of UDP discovery entirely. If every device is configured that way, discovery never runs.

Set `version` as well as `ip` if your devices are on a different subnet from Homebridge.
Discovery uses UDP broadcasts, which routers do not forward, so those devices can never be
discovered. With only `ip` set, the plugin still waits out the discovery window first,
because discovery is where the protocol version would otherwise come from.
:::

## Temporarily Disabling a Device

Set `disabled` to skip a device without deleting the configuration you had to work to
obtain:

```json
{
  "type": "Outlet",
  "name": "Holiday Lights",
  "id": "xxxxxxxxxxxxxxxxxxxx",
  "key": "xxxxxxxxxxxxxxxx",
  "ip": "192.0.2.120",
  "version": "3.3",
  "disabled": true
}
```

A disabled device is left out of discovery, is never connected to, and its cached accessory
is removed from HomeKit on the next restart. Nothing about it is retried, so it produces no
reconnect messages while it is off.

Clear the flag and restart to bring it back.

## Multiple Devices

Add multiple entries to the `devices` array:

```json
{
  "platforms": [
    {
      "platform": "TuyaLocalPlatform",
      "devices": [
        {
          "name": "Living Room Light",
          "type": "RGBTWLight",
          "id": "REPLACE_WITH_DEVICE_ID",
          "key": "REPLACE_WITH_LOCAL_KEY"
        },
        {
          "name": "Bedroom Dehumidifier",
          "type": "Dehumidifier",
          "id": "REPLACE_WITH_DEVICE_ID",
          "key": "REPLACE_WITH_LOCAL_KEY"
        }
      ]
    }
  ]
}
```

## Accessory Names and Independence

Each configured device remains independent in Apple Home and Matter. A multi-button Tuya switch
remains one configured accessory with a separate named service for each button. Matching names do
not merge devices or relay their state. Use Apple Home to group devices when desired.

The configured `name` is used for an accessory. Saved Homebridge UI custom names are applied to
`Outlet` and `SimpleLight` accessories and to individual `Switch` buttons when Homebridge restarts.
For a multi-switch device, `switchNames` follows data-point order: the first name is used for
switch 1 / DP 1, the second for switch 2 / DP 2, and so on.

Legacy `linkedSwitchGroups`, `disableSameNameSwitchMerging`, and `excludeFromRelayGroups` settings
are ignored. Remove those entries from older configurations.

## Device-Specific Options

Some device types accept additional context parameters. See the [Supported Device Types](./device-types) page for details.
