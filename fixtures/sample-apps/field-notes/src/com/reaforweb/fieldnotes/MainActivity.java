package com.reaforweb.fieldnotes;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Button;
import com.reaforweb.fieldnotes.data.NotesStore;

public class MainActivity extends BaseActivity {
    private final Places places = new Places(this);
    private NotesStore store;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        store = new NotesStore(this);
        Button button = new Button(this);
        button.setOnClickListener(v -> new PhotoTaker().take());
        button.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                startActivity(new Intent(MainActivity.this, SettingsActivity.class));
                return true;
            }
        });
        WebView help = new WebView(this);
        help.addJavascriptInterface(this, "FieldNotes");
        help.loadUrl("file:///android_asset/help.html");
        requestPermissions(new String[] {Manifest.permission.CAMERA}, 1);
        setContentView(button);
    }

    @JavascriptInterface
    public void share(String text) {
        store.add(text + " " + places.last());
        startService(new Intent(this, SyncService.class));
    }

    /** Not marked, so no page can call it. */
    public void secret() {}
}
