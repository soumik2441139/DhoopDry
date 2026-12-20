package com.dhoopdry.app;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.security.MessageDigest;
import java.util.Locale;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "DhoopDryMapIdentity")
public class DhoopDryMapIdentity extends Plugin {
    @SuppressWarnings("deprecation")
    @PluginMethod
    public void getIdentity(PluginCall call) {
        try {
            String packageName = getContext().getPackageName();
            PackageManager manager = getContext().getPackageManager();
            Signature[] signatures;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo info = manager.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES);
                signatures = info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
            } else {
                signatures = manager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES).signatures;
            }
            if (signatures == null || signatures.length != 1) {
                call.reject("App signing certificate is unavailable", "MAP_IDENTITY_UNAVAILABLE");
                return;
            }
            // AWS Location's Android client restriction identifies the public signing certificate by SHA-1.
            byte[] fingerprint = MessageDigest.getInstance("SHA-1").digest(signatures[0].toByteArray());
            StringBuilder formatted = new StringBuilder();
            for (byte element : fingerprint) {
                if (formatted.length() > 0) formatted.append(':');
                formatted.append(String.format(Locale.ROOT, "%02X", element & 0xff));
            }
            JSObject result = new JSObject();
            result.put("packageName", packageName);
            result.put("fingerprint", formatted.toString());
            call.resolve(result);
        } catch (PackageManager.NameNotFoundException | java.security.NoSuchAlgorithmException e) {
            call.reject("App signing certificate is unavailable", "MAP_IDENTITY_UNAVAILABLE");
        }
    }
}
