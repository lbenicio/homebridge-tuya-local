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

## Platform Options

| Parameter                  | Default | Description                                                                |
| -------------------------- | ------- | -------------------------------------------------------------------------- |
| `hideMatterDuplicatesInUi` | `false` | Hide this bridge's Matter rows in Config UI X while keeping Matter active. |

When `hideMatterDuplicatesInUi` is enabled and both HomeKit and Matter are active, the plugin
adds the child bridge username to Config UI X's **Accessory Control > Instance Blacklist**.
This changes the Config UI X platform settings in Homebridge's config file. The filter hides
Matter rows from the UI only; it does not unregister Matter accessories or remove them from
Matter controllers. Restart Homebridge after enabling or disabling the option so Config UI X
loads the updated setting.

Devices hidden in the Homebridge UI accessory layout are excluded from linked control groups.
Use `hideFromHome: true` to keep a device connected to the plugin but omit it from both Apple
Home and the Matter bridge. Use `hideFromMatter: true` when the device should remain in Apple
Home but not be exposed through Matter.

When both protocols are enabled, Homebridge UI displays separate HomeKit and Matter rows. Use
`hideMatterDuplicatesInUi: true` to show only the HomeKit row while keeping the Matter bridge
active.

Matching on/off button names are combined into one relay control as described below. Matter
accessories with the same device name remain separate; only duplicate button endpoints that are
part of a matching on/off group are omitted from their original accessory.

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

## Same-Named On/Off Controls

Active `simplelight` devices and individual buttons on `Switch` devices are grouped when their
HomeKit names match. Matching ignores capitalization and surrounding whitespace. `SimpleLight`
uses the configured device name. A `Switch` button uses its `switchNames` entry, or its saved
Homebridge UI custom name when one is set; otherwise it uses `{device name} {button number}`.

The plugin keeps every group member connected and relays on/off state between them. It exposes one
control for the group and removes duplicate button services from their physical switch accessories.
Other buttons on those accessories remain available. A `SimpleLight` is preferred as the visible
control when a group contains one. Devices with dimming, color, or other controls are not grouped.

Changing a saved Homebridge UI name refreshes relay membership automatically. Restart Homebridge
to apply changes to which accessories and button services are exposed.

`linkedSwitchGroups` also synchronizes configured data points, but does not by itself merge
accessories. It can be used for linked devices that should remain visible separately in HomeKit.
Disabled devices and devices hidden by this plugin, such as gateways, are excluded from relay groups.
Devices marked hidden in Homebridge Config UI's saved accessory layout are also excluded automatically.
The layout is per Homebridge UI account; if any saved layout hides a device, it is excluded from
relay groups for the plugin. Layout changes are detected automatically and update relay groups without
restarting Homebridge. This updates relay membership only; changes to configured devices or automatic
accessory grouping still take effect when the platform starts. If the layout file cannot be read, set
`excludeFromRelayGroups` to keep a device connected while excluding it from all relay groups.

For a multi-switch device, `switchNames` follows the switch data-point order: the first name is
used for switch 1 / DP 1, the second for switch 2 / DP 2, and so on. Matching `switchNames` across
devices automatically groups those on/off controls. The plugin cannot infer the physical
left-to-right button order if a device reports its DPs differently.

## Device-Specific Options

Some device types accept additional context parameters. See the [Supported Device Types](./device-types) page for details.
