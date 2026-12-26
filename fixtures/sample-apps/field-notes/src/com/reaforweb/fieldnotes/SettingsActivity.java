package com.reaforweb.fieldnotes;

import android.os.Bundle;

public class SettingsActivity extends BaseActivity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String name = state == null ? "settings" : "settings-" + pasted();
        getSharedPreferences(name, 0);
        getSharedPreferences("look", 0);
        getFragmentManager().beginTransaction().add(new LookFragment(), "look").commit();
    }
}
