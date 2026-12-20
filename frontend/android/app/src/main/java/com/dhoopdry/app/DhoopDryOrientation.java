package com.dhoopdry.app;

import android.content.Context;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.SystemClock;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "DhoopDryOrientation")
public class DhoopDryOrientation extends Plugin implements SensorEventListener {
    private final float[] rotation = new float[9];
    private SensorManager sensorManager;
    private float declination;
    private long lastReading;

    @PluginMethod
    public void start(PluginCall call) {
        Double latitude = call.getDouble("latitude");
        Double longitude = call.getDouble("longitude");
        if (latitude == null || longitude == null ||
                !Double.isFinite(latitude) || Math.abs(latitude) > 90 ||
                !Double.isFinite(longitude) || Math.abs(longitude) > 180) {
            call.reject("Select a valid location", "LOCATION_REQUIRED");
            return;
        }
        getActivity().runOnUiThread(() -> {
            boolean hasFocus = getActivity().getWindow().getDecorView().hasWindowFocus();
            if (!hasFocus) {
                call.reject("Open the camera screen first", "SENSOR_INACTIVE");
                return;
            }
            stopReading();
            sensorManager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
            Sensor sensor = sensorManager == null ? null : sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
            if (sensor == null) {
                call.reject("Absolute rotation sensor is unavailable", "SENSOR_UNAVAILABLE");
                return;
            }
            declination = new GeomagneticField(latitude.floatValue(), longitude.floatValue(), 0,
                    System.currentTimeMillis()).getDeclination();
            if (!sensorManager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_UI)) {
                call.reject("Absolute rotation sensor could not start", "SENSOR_UNAVAILABLE");
                return;
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            stopReading();
            call.resolve();
        });
    }

    @Override
    protected void handleOnPause() {
        stopReading();
    }

    @Override
    protected void handleOnDestroy() {
        stopReading();
    }

    private void stopReading() {
        if (sensorManager != null) sensorManager.unregisterListener(this);
        lastReading = 0;
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override
    public void onSensorChanged(SensorEvent event) {
        long now = SystemClock.elapsedRealtime();
        if (now - lastReading < 100) return;
        lastReading = now;

        SensorManager.getRotationMatrixFromVector(rotation, event.values);
        // Device negative Z is the nominal rear-camera axis in east, north and up coordinates.
        double east = -rotation[2];
        double north = -rotation[5];
        double up = -rotation[8];
        double horizontal = Math.hypot(east, north);
        // A steep view makes the bearing undefined. Reject excessive roll for portrait capture.
        if (horizontal < 0.15 || Math.abs(rotation[6]) > 0.42 ||
                event.accuracy < SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM) return;

        double bearing = Math.toDegrees(Math.atan2(east, north)) + declination;
        JSObject result = new JSObject();
        result.put("heading", (bearing + 360) % 360);
        result.put("pitch", Math.toDegrees(Math.atan2(up, horizontal)));
        if (event.values.length >= 5 && Float.isFinite(event.values[4]) && event.values[4] >= 0) {
            result.put("headingAccuracy", Math.toDegrees(event.values[4]));
        }
        notifyListeners("pose", result);
    }
}
