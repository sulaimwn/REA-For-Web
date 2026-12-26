package com.reaforweb.fieldnotes;

import android.app.Activity;
import android.content.ClipboardManager;

/** What both screens share. */
abstract class BaseActivity extends Activity {
    protected CharSequence pasted() {
        return ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).getPrimaryClip().getItemAt(0).getText();
    }
}
