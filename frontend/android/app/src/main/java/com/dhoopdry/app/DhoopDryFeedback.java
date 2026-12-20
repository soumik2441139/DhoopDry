package com.dhoopdry.app;

import android.view.SoundEffectConstants;
import android.view.View;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "DhoopDryFeedback")
public class DhoopDryFeedback extends Plugin {
    @PluginMethod
    public void tap(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            View focused = getActivity().getWindow().getDecorView();
            if (focused.hasWindowFocus()) {
                focused.playSoundEffect(SoundEffectConstants.CLICK);
            }
            call.resolve();
        });
    }
}
