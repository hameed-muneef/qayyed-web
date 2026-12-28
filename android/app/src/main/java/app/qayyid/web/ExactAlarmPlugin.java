package app.qayyid.web;

import android.app.AlarmManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Whether this phone will let the app hold an exact alarm, and the system screen that grants it.
 *
 * Since Android 12 an exact alarm needs the «Alarms &amp; reminders» special access. It is not a runtime permission and it
 * cannot be requested with a dialog: the app can only check it and send the merchant to the one screen that switches it
 * on. Without it the local-notifications plugin throws when it is asked for an exact alarm, which is a reminder that
 * silently never exists - so the app checks first, asks once when reminders are switched on, and schedules exact only
 * when the answer is yes.
 */
@CapacitorPlugin(name = "ExactAlarm")
public class ExactAlarmPlugin extends Plugin {

  @PluginMethod
  public void canScheduleExact(PluginCall call) {
    JSObject result = new JSObject();
    result.put("granted", canScheduleExact(getContext()));
    call.resolve(result);
  }

  @PluginMethod
  public void requestExact(PluginCall call) {
    if (!canScheduleExact(getContext()) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      try {
        Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
      } catch (Exception ignored) {
        // A phone with no such screen: the answer below is the truth, and the app falls back to an inexact alarm.
      }
    }
    JSObject result = new JSObject();
    result.put("granted", canScheduleExact(getContext()));
    call.resolve(result);
  }

  private boolean canScheduleExact(Context context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      return true;
    }
    AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    return manager != null && manager.canScheduleExactAlarms();
  }
}
