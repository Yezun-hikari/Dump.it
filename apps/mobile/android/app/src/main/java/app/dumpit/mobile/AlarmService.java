package app.dumpit.mobile;

import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.io.IOException;
import org.json.JSONException;
import org.json.JSONObject;

/** Rings for an urgent reminder until the user reacts. */
public class AlarmService extends Service {

    private static final AudioAttributes ALARM = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();

    static JSONObject ringing;
    private MediaPlayer player;

    /** False when Android does not allow it now, for example after a change of the clock. */
    static boolean start(Context context, JSONObject reminder) {
        // The broadcast's wake lock ends before the service runs.
        context.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dumpit:alarm").acquire(10_000);
        try {
            context.startForegroundService(new Intent(context, AlarmService.class).putExtra("reminder", reminder.toString()));
            return true;
        } catch (IllegalStateException e) {
            Log.w("Dumpit", "Alarm not allowed, showing a notification", e);
            return false;
        }
    }

    static void stop(Context context, JSONObject reminder) {
        if (ringing != null && ringing.optString("tag").equals(reminder.optString("tag"))) context.stopService(new Intent(context, AlarmService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        JSONObject reminder;
        try {
            reminder = new JSONObject(intent.getStringExtra("reminder"));
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        // Two at the same time: the newer one rings, the older one stays as a normal notification.
        if (ringing != null && !ringing.optString("tag").equals(reminder.optString("tag"))) {
            Reminders.notify(this, ringing, Reminders.reminder(this, Reminders.CHANNEL, ringing).build());
        }
        ringing = reminder;

        PendingIntent screen = PendingIntent.getActivity(this, 0, new Intent(this, AlarmActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = Reminders.action(this, ReminderReceiver.STOP, reminder);
        ServiceCompat.startForeground(this, 1, Reminders.reminder(this, Reminders.CHANNEL_URGENT, reminder)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setContentIntent(screen)
            .setFullScreenIntent(screen, true)
            .setDeleteIntent(stop) // since Android 14 it can be swiped away
            .setOngoing(true)
            .setAutoCancel(false)
            .addAction(0, Store.localized(this).getString(R.string.stop), stop)
            .build(), Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED : 0);
        AlarmActivity.refresh();
        if (player == null) ring();
        return START_REDELIVER_INTENT;
    }

    private void ring() {
        getSystemService(AudioManager.class).requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
        getSystemService(Vibrator.class).vibrate(VibrationEffect.createWaveform(new long[] { 0, 800, 800 }, 0), ALARM);
        // A phone can be set to no alarm sound, or its file can be gone.
        for (int type : new int[] { RingtoneManager.TYPE_ALARM, RingtoneManager.TYPE_RINGTONE, RingtoneManager.TYPE_NOTIFICATION }) {
            player = new MediaPlayer();
            try {
                player.setAudioAttributes(ALARM);
                player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
                player.setLooping(true);
                player.setDataSource(this, RingtoneManager.getDefaultUri(type));
                player.prepare();
                player.start();
                return;
            } catch (IOException | RuntimeException e) {
                Log.w("Dumpit", "Alarm sound " + type + " not playable", e);
                player.release();
            }
        }
        player = null;
    }

    @Override
    public void onDestroy() {
        ringing = null;
        if (player != null) player.release();
        getSystemService(Vibrator.class).cancel();
        getSystemService(AudioManager.class).abandonAudioFocus(null);
        AlarmActivity.refresh();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
