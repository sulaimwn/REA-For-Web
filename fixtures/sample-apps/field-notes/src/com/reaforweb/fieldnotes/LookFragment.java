package com.reaforweb.fieldnotes;

import android.app.Fragment;
import android.os.Vibrator;

public class LookFragment extends Fragment {
    @Override
    public void onResume() {
        super.onResume();
        ((Vibrator) getActivity().getSystemService("vibrator")).vibrate(20);
    }
}
