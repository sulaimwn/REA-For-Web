package com.reaforweb.fieldnotes;

import android.hardware.Camera;

class PhotoTaker {
    void take() {
        open().startPreview();
    }

    private Camera open() {
        return Camera.open();
    }
}
