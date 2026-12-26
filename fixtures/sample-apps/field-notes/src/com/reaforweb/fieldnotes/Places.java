package com.reaforweb.fieldnotes;

import android.content.Context;
import android.location.LocationManager;

class Places {
    private final Context context;

    Places(Context context) {
        this.context = context;
    }

    String last() {
        return String.valueOf(((LocationManager) context.getSystemService(Context.LOCATION_SERVICE)).getLastKnownLocation("gps"));
    }
}
