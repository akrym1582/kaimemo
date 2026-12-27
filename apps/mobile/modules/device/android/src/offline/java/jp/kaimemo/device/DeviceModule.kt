package jp.kaimemo.device

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DeviceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KaimemoDevice")
    media(this@DeviceModule)
  }
}
