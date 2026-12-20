package com.dhoopdry.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DhoopDryFeedback.class);
        registerPlugin(DhoopDryOrientation.class);
        registerPlugin(DhoopDryMapIdentity.class);
        super.onCreate(savedInstanceState);
    }
}
