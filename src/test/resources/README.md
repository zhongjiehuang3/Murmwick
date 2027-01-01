# Provider test fixtures

[`catalog.json`](catalog.json) and [`api-platforms.json`](api-platforms.json) preserve the original model IDs and platform links for OpenAI protocol tests, including saved conversations. Maven loads these snapshots on the test classpath only.

The WAR uses the active catalogue in [`src/main/resources/`](../../main/resources/). During the build, [`verify-provider-switch.py`](../../../scripts/verify-provider-switch.py) checks the packaged provider first, then tests a synthetic provider in an extracted copy. Neither check contacts a provider.
