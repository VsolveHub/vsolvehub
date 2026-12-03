# OneSignal finds the notification extension by the class name in the manifest's meta-data, so
# release shrinking must not remove or rename it, or job alerts silently fall back to OneSignal's
# own once-only sound.
-keep class com.vsolve.jobalerts.** { *; }
