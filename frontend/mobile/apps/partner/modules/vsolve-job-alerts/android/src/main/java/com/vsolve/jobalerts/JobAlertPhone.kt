package com.vsolve.jobalerts

import android.app.Activity
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat

/**
 * The phone's own settings a job alert depends on, read without asking the Partner anything, and
 * the settings page that fixes each one.
 *
 * The setup screen asks once, at registration; after that the app runs this silent check every
 * time the Partner goes online and only speaks up when something changed (a battery saver that
 * switched itself on, alerts turned off from the shade, a phone update that reset full-screen
 * alerts, the alarm volume at zero).
 */
object JobAlertPhone {
  fun status(context: Context): Map<String, Any> {
    JobAlertNotifier.ensureChannel(context)
    val notifications = NotificationManagerCompat.from(context).areNotificationsEnabled()
    val channel = JobAlertNotifier.channel(context)
    val channelOn = Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
      (channel != null && channel.importance >= NotificationManager.IMPORTANCE_HIGH)
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    val alarmVolume = (audio?.getStreamVolume(AudioManager.STREAM_ALARM) ?: 0) > 0
    val manager = context.getSystemService(NotificationManager::class.java)
    val fullScreen = if (Build.VERSION.SDK_INT >= 34) manager?.canUseFullScreenIntent() ?: false else true
    val power = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val battery = power?.isIgnoringBatteryOptimizations(context.packageName) ?: true
    return mapOf(
      "notifications" to notifications,
      "channelOn" to channelOn,
      // The ring plays on the alarm stream, so on silent it needs the alarm volume, not the ringer.
      "ringOnSilent" to (notifications && channelOn && alarmVolume),
      "alarmVolume" to alarmVolume,
      "fullScreen" to fullScreen,
      "batteryUnrestricted" to battery,
      "manufacturer" to Build.MANUFACTURER.orEmpty().lowercase(),
      // 1.5.3: "Display over other apps", for the floating offer card while the phone is in use.
      "overlay" to FloatingOfferCard.allowed(context),
    )
  }

  /** Opens the settings page that fixes `kind`. False when the phone has no such page. */
  fun openSettings(context: Context, activity: Activity?, kind: String): Boolean {
    val pkg = context.packageName
    val candidates: List<Intent> = when (kind) {
      "notifications" -> listOf(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg),
      )
      "channel" -> listOf(
        Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
          .putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
          .putExtra(Settings.EXTRA_CHANNEL_ID, JobAlertNotifier.CHANNEL_ID),
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg),
      )
      "full_screen" -> if (Build.VERSION.SDK_INT >= 34) {
        listOf(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:$pkg")))
      } else {
        emptyList()
      }
      // App info: Battery → Unrestricted. The direct "ignore optimisations" request needs a
      // permission Google Play restricts, so the Partner picks it there.
      "battery" -> listOf(appDetails(pkg))
      "alarm_volume" -> listOf(Intent(Settings.ACTION_SOUND_SETTINGS))
      "overlay" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        listOf(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$pkg")))
      } else {
        emptyList()
      }
      // Xiaomi, Redmi and Poco ask separately for "Display pop-up windows while running in the
      // background", which both offer cards need. Only their own permission page has it.
      "popups" -> miuiPermissionPages(pkg)
      "autostart" -> autostartPages() + appDetails(pkg)
      else -> emptyList()
    } + appDetails(pkg)

    for (intent in candidates) {
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        if (activity != null) activity.startActivity(intent) else context.startActivity(intent)
        return true
      } catch (_: Exception) {
        // That page does not exist on this phone; try the next one.
      }
    }
    return false
  }

  private fun miuiPermissionPages(pkg: String): List<Intent> = listOf(
    "com.miui.permcenter.permissions.PermissionsEditorActivity",
    "com.miui.permcenter.permissions.AppPermissionsEditorActivity",
  ).map { cls ->
    Intent("miui.intent.action.APP_PERM_EDITOR")
      .setClassName("com.miui.securitycenter", cls)
      .putExtra("extra_pkgname", pkg)
  }

  private fun appDetails(pkg: String) =
    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))

  /**
   * The "Autostart" pages of the phone makers that stop apps from waking for a push. No app can
   * read this setting, so the setup screen can only open it and ask.
   */
  private fun autostartPages(): List<Intent> = listOf(
    "com.miui.securitycenter" to "com.miui.permcenter.autostart.AutoStartManagementActivity",
    "com.coloros.safecenter" to "com.coloros.safecenter.permission.startup.StartupAppListActivity",
    "com.oplus.safecenter" to "com.oplus.safecenter.permission.startup.StartupAppListActivity",
    "com.vivo.permissionmanager" to "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
    "com.iqoo.secure" to "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity",
    "com.huawei.systemmanager" to "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
    "com.samsung.android.lool" to "com.samsung.android.sm.battery.ui.BatteryActivity",
  ).map { (pkg, cls) -> Intent().setComponent(ComponentName(pkg, cls)) }
}
