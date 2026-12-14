package ru.cuei.player.localfs;

import android.content.Intent;
import android.content.UriPermission;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStream;
import java.io.OutputStream;
import org.json.JSONObject;

/**
 * Доступ к локальным файлам через Storage Access Framework.
 *
 * JS-слой (адаптер `saf`) видит opaque-ссылки: uri дерева и documentId внутри
 * него. Ни один SAF-объект в мост не уходит, поэтому ссылки переживают
 * structuredClone и лежат в IndexedDB.
 */
@CapacitorPlugin(name = "LocalFs")
public class LocalFsPlugin extends Plugin {

    /**
     * Имя метода-колбэка: Capacitor ищет лончер в карте по имени Java-метода,
     * а не по произвольной строке.
     */
    private static final String PICK_CALLBACK = "onPickResult";

    private SafTree tree;
    private SafStore store;
    private SafStreams streams;

    @Override
    public void load() {
        tree = new SafTree(getContext());
        store = new SafStore(getContext());
        streams = new SafStreams();
    }

    @Override
    protected void handleOnDestroy() {
        streams.closeAll();
        super.handleOnDestroy();
    }

    // --- Выбор и хранение папок --------------------------------------

    @PluginMethod
    public void pick(PluginCall call) {
        boolean writable = call.getBoolean("writable", false);

        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (writable) {
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        }
        startActivityForResult(call, intent, PICK_CALLBACK);
    }

    @ActivityCallback
    private void onPickResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        JSObject answer = new JSObject();
        answer.put("ref", JSONObject.NULL);
        if (result.getData() == null || result.getData().getData() == null) {
            call.resolve(answer);
            return;
        }

        Uri treeUri = result.getData().getData();
        boolean writable = call.getBoolean("writable", false);
        int flags = writable
                ? Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                : Intent.FLAG_GRANT_READ_URI_PERMISSION;

        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, flags);
        } catch (SecurityException ignored) {
            // Часть провайдеров persistable-разрешение не даёт: доступ живёт до перезапуска.
        }

        answer.put("ref", refOf(treeUri.toString(),
                DocumentsContract.getTreeDocumentId(treeUri),
                tree.treeName(treeUri.toString()),
                writable));
        call.resolve(answer);
    }

    @PluginMethod
    public void savedDirs(PluginCall call) {
        JSArray array = new JSArray();
        for (SafStore.SavedDir dir : store.saved()) {
            JSObject json = new JSObject();
            json.put("name", dir.name);
            json.put("uri", dir.uri);
            json.put("writable", dir.writable);
            json.put("documentId", tree.treeDocumentId(dir.uri));
            array.put(json);
        }
        JSObject result = new JSObject();
        result.put("dirs", array);
        call.resolve(result);
    }

    @PluginMethod
    public void saveDir(PluginCall call) {
        boolean saved = store.save(new SafStore.SavedDir(
                call.getString("name", ""),
                call.getString("uri", ""),
                call.getBoolean("writable", true)));

        JSObject result = new JSObject();
        result.put("saved", saved);
        call.resolve(result);
    }

    @PluginMethod
    public void forgetDir(PluginCall call) {
        store.forget(call.getString("name", ""));
        call.resolve();
    }

    @PluginMethod
    public void clearSavedDirs(PluginCall call) {
        store.clear();
        call.resolve();
    }

    // --- Листинг и пути ----------------------------------------------

    @PluginMethod
    public void list(PluginCall call) {
        String treeUri = call.getString("uri");
        String documentId = call.getString("documentId");
        if (treeUri == null || documentId == null) {
            call.reject("SAF: не задан каталог");
            return;
        }

        JSArray array = new JSArray();
        for (SafEntry entry : tree.list(treeUri, documentId)) {
            JSObject item = new JSObject();
            item.put("name", entry.name);
            item.put("isDirectory", entry.isDirectory);
            item.put("documentId", entry.documentId);
            item.put("size", entry.size);
            array.put(item);
        }

        JSObject result = new JSObject();
        result.put("entries", array);
        call.resolve(result);
    }

    @PluginMethod
    public void ensureDir(PluginCall call) {
        String treeUri = call.getString("uri");
        String path = call.getString("path", "");
        String documentId = ensure(call, treeUri, call.getString("documentId"), path, true);
        if (documentId == null) {
            return;
        }
        call.resolve(refOf(treeUri, documentId, leafName(path)));
    }

    @PluginMethod
    public void getDir(PluginCall call) {
        String treeUri = call.getString("uri");
        String path = call.getString("path", "");
        String documentId = ensure(call, treeUri, call.getString("documentId"), path, false);

        JSObject answer = new JSObject();
        answer.put("ref", JSONObject.NULL);
        if (documentId != null) {
            answer.put("ref", refOf(treeUri, documentId, leafName(path)));
        }
        call.resolve(answer);
    }

    // --- Файлы --------------------------------------------------------

    @PluginMethod
    public void openWrite(PluginCall call) {
        String treeUri = call.getString("uri");
        String path = call.getString("path", "");
        String[] segments = split(path);
        if (segments.length == 0) {
            call.reject("SAF: пустой путь файла");
            return;
        }

        String fileName = segments[segments.length - 1];
        String parentPath = join(segments, segments.length - 1);
        String parent = tree.findPath(treeUri, call.getString("documentId"), split(parentPath));
        if (parent == null) {
            parent = tree.ensurePath(treeUri, call.getString("documentId"), split(parentPath));
        }

        String fileDocumentId = tree.createFile(treeUri, parent, fileName, "application/octet-stream");
        OutputStream stream = openWriteStream(treeUri, fileDocumentId);
        if (stream == null) {
            call.reject("SAF: файл недоступен для записи: " + path);
            return;
        }

        JSObject result = refOf(treeUri, fileDocumentId, fileName);
        result.put("handle", streams.openWriter(stream));
        call.resolve(result);
    }

    @PluginMethod
    public void writeChunk(PluginCall call) {
        try {
            streams.writeChunk(call.getString("handle", ""), call.getString("data", ""));
            call.resolve();
        } catch (Exception error) {
            call.reject("SAF: не удалось записать чанк", error);
        }
    }

    @PluginMethod
    public void closeWrite(PluginCall call) {
        String handle = call.getString("handle", "");
        JSObject result = new JSObject();
        result.put("closed", streams.close(handle, false));
        call.resolve(result);
    }

    @PluginMethod
    public void abortWrite(PluginCall call) {
        String handle = call.getString("handle", "");
        String uri = call.getString("uri");
        String documentId = call.getString("documentId");

        streams.close(handle, false);
        if (uri != null && documentId != null) {
            tree.delete(uri, documentId);
        }
        call.resolve();
    }

    @PluginMethod
    public void removeFile(PluginCall call) {
        String treeUri = call.getString("uri");
        String documentId = tree.findFile(treeUri, call.getString("documentId"),
                split(call.getString("path", "")));
        if (documentId != null) {
            tree.delete(treeUri, documentId);
        }
        call.resolve();
    }

    @PluginMethod
    public void openRead(PluginCall call) {
        String treeUri = call.getString("uri");
        String documentId = call.getString("documentId");
        if (treeUri == null || documentId == null) {
            call.reject("SAF: не задан файл");
            return;
        }

        InputStream stream = openReadStream(treeUri, documentId);
        if (stream == null) {
            call.reject("SAF: файл недоступен для чтения");
            return;
        }

        JSObject result = new JSObject();
        result.put("handle", streams.openReader(stream));
        call.resolve(result);
    }

    @PluginMethod
    public void readChunk(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("data", streams.readChunk(call.getString("handle", "")));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("SAF: не удалось прочитать чанк", error);
        }
    }

    @PluginMethod
    public void closeRead(PluginCall call) {
        streams.close(call.getString("handle", ""), true);
        call.resolve();
    }

    @PluginMethod
    public void permissionState(PluginCall call) {
        String uri = call.getString("uri", "");
        boolean granted = false;
        for (UriPermission permission : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (permission.isReadPermission() && uri.equals(permission.getUri().toString())) {
                granted = true;
                break;
            }
        }

        JSObject result = new JSObject();
        result.put("state", granted ? "granted" : "denied");
        call.resolve(result);
    }

    // --- Вспомогательное ----------------------------------------------

    /**
     * Разбирает путь. Возвращает null и отклоняет вызов, если каталог не найден
     * и создавать его нельзя.
     */
    private String ensure(PluginCall call, String treeUri, String documentId, String path, boolean create) {
        if (treeUri == null || documentId == null) {
            call.reject("SAF: не задан каталог");
            return null;
        }
        String[] segments = split(path);
        if (segments.length == 0) {
            return documentId;
        }
        return create
                ? tree.ensurePath(treeUri, documentId, segments)
                : tree.findPath(treeUri, documentId, segments);
    }

    private JSObject refOf(String treeUri, String documentId, String name) {
        JSObject ref = new JSObject();
        ref.put("uri", treeUri);
        ref.put("documentId", documentId);
        ref.put("name", name);
        return ref;
    }

    private JSObject refOf(String treeUri, String documentId, String name, boolean writable) {
        JSObject ref = refOf(treeUri, documentId, name);
        ref.put("writable", writable);
        return ref;
    }

    private InputStream openReadStream(String treeUri, String documentId) {
        try {
            return getContext().getContentResolver().openInputStream(
                    DocumentsContract.buildDocumentUriUsingTree(Uri.parse(treeUri), documentId));
        } catch (Exception error) {
            return null;
        }
    }

    private OutputStream openWriteStream(String treeUri, String documentId) {
        try {
            return getContext().getContentResolver().openOutputStream(
                    DocumentsContract.buildDocumentUriUsingTree(Uri.parse(treeUri), documentId), "wt");
        } catch (Exception error) {
            return null;
        }
    }

    private static String[] split(String path) {
        if (path == null || path.isEmpty()) {
            return new String[0];
        }
        return path.split("/");
    }

    /** Имя последнего сегмента пути. */
    private static String leafName(String path) {
        String[] segments = split(path);
        return segments.length == 0 ? "" : segments[segments.length - 1];
    }

    private static String join(String[] segments, int count) {
        if (count <= 0) {
            return "";
        }
        StringBuilder builder = new StringBuilder();
        for (int i = 0; i < count; i++) {
            if (builder.length() > 0) {
                builder.append('/');
            }
            builder.append(segments[i]);
        }
        return builder.toString();
    }
}