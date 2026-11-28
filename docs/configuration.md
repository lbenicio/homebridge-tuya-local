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

| Parameter      | Required | Description                                                           |
| -------------- | -------- | --------------------------------------------------------------------- |
| `name`         | Yes      | Friendly name shown in HomeKit                                        |
| `type`         | Yes      | Device type identifier (see [Supported Device Types](./device-types)) |
| `id`           | Yes      | Tuya Device ID                                                        |
| `key`          | Yes      | Local Key for LAN communication                                       |
| `ip`           | No       | Static IP address (skips auto-discovery when `version` is also set)   |
| `manufacturer` | No       | Manufacturer name shown in HomeKit                                    |
| `model`        | No       | Model name shown in HomeKit                                           |
| `version`      | No       | Tuya protocol version (`3.1`, `3.3`, `3.4`, or `3.5`)                 |
| `disabled`     | No       | Skip this device and remove it from HomeKit, keeping its config       |
| `hideFromHome` | No       | Do not publish to Apple Home or Matter; keep the device connected    |
| `hideFromMatter` | No      | Keep the device in Homebridge, but do not publish it to Matter         |

Homebridge Config UI X accessory-layout hiding is stored by the UI and is not exposed to
platform plugins, so it cannot be mirrored automatically. Use `hideFromHome: true` to keep a
device connected to the plugin but omit it from both Apple Home and the Matter bridge. Use
`hideFromMatter: true` when the device should remain in Apple Home but not be exposed through
Matter.

Switch devices with the same name are merged into one Matter accessory by default. Set
`disableSameNameSwitchMerging: true` at the platform level to keep them separate, for example
when you need to rename them independently. This option only affects devices configured as
`Switch`; other device types are never merged by name.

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

## Device-Specific Options

Some device types accept additional context parameters. See the [Supported Device Types](./device-types) page for details.

