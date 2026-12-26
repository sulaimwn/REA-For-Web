package com.reaforweb.fieldnotes;

import android.app.Application;
import com.adjust.sdk.Adjust;

/** Runs before any part of the app does. */
public class FieldNotes extends Application {
    static { System.loadLibrary("fieldnotes"); }

    @Override
    public void onCreate() {
        super.onCreate();
        Adjust.onCreate("fieldnotes");
        getSharedPreferences("first-run", MODE_PRIVATE).edit().putBoolean("seen", true).apply();
    }
}
