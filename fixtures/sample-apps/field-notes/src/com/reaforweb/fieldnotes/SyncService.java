package com.reaforweb.fieldnotes;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;
import com.reaforweb.fieldnotes.data.Sender;
import com.reaforweb.fieldnotes.data.WebSender;

public class SyncService extends Service {
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Sender sender = new WebSender(getString(R.string.server));
        new Thread(() -> sender.send("{}")).start();
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
