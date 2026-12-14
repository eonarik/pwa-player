package ru.cuei.player;

import android.content.pm.ApplicationInfo;
import android.net.http.SslError;
import android.os.Bundle;
import android.util.Log;
import android.webkit.SslErrorHandler;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import ru.cuei.player.localfs.LocalFsPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LocalFsPlugin.class);
        super.onCreate(savedInstanceState);
        trustDevServerCertificate();
    }

    /**
     * Dev-сборка ходит на сервер по https с самоподписанным сертификатом, а WebView
     * его не принимает: запросы падают с ERR_CERT_AUTHORITY_INVALID. В debug ошибки
     * TLS пропускаем, release проверяет сертификат как обычно.
     */
    private void trustDevServerCertificate() {
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (!debuggable) {
            return;
        }
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                Log.w("CUEI", "TLS error ignored in debug build: " + error.getUrl());
                handler.proceed();
            }
        });
    }
}
