package ru.cuei.player.localfs;

import android.util.Base64;
import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Открытые потоки SAF, доступные по числовому id из JS.
 *
 * Мост Capacitor переносит только JSON, поэтому байты идут чанками в base64:
 * весь файл в память не грузится ни на стороне приложения, ни на стороне WebView.
 */
public final class SafStreams {

    private static final int DEFAULT_CHUNK_BYTES = 256 * 1024;

    private final Map<String, InputStream> readers = new ConcurrentHashMap<>();
    private final Map<String, OutputStream> writers = new ConcurrentHashMap<>();

    public String openReader(InputStream stream) {
        String id = nextId();
        readers.put(id, stream);
        return id;
    }

    public String openWriter(OutputStream stream) {
        String id = nextId();
        writers.put(id, stream);
        return id;
    }

    /** Читает порцию байт в base64. Пустая строка - конец потока. */
    public String readChunk(String id) throws IOException {
        InputStream stream = readers.get(id);
        if (stream == null) {
            throw new IOException("SAF: читатель " + id + " не открыт");
        }
        byte[] buffer = new byte[DEFAULT_CHUNK_BYTES];
        int read = stream.read(buffer);
        if (read < 0) {
            return "";
        }
        if (read == buffer.length) {
            return Base64.encodeToString(buffer, Base64.NO_WRAP);
        }
        byte[] tail = new byte[read];
        System.arraycopy(buffer, 0, tail, 0, read);
        return Base64.encodeToString(tail, Base64.NO_WRAP);
    }

    public void writeChunk(String id, String base64) throws IOException {
        OutputStream stream = writers.get(id);
        if (stream == null) {
            throw new IOException("SAF: писатель " + id + " не открыт");
        }
        stream.write(Base64.decode(base64, Base64.NO_WRAP));
    }

    /** Закрывает поток и освобождает id. Возвращает true, если поток был открыт. */
    public boolean close(String id, boolean forReading) {
        Map<String, ? extends Closeable> registry = forReading ? readers : writers;
        Closeable stream = registry.remove(id);
        if (stream == null) {
            return false;
        }
        try {
            stream.close();
            return true;
        } catch (IOException ignored) {
            return false;
        }
    }

    /** Закрывает все потоки: вызывается при уничтожении Activity. */
    public void closeAll() {
        readers.keySet().forEach(id -> close(id, true));
        writers.keySet().forEach(id -> close(id, false));
    }

    private static String nextId() {
        return UUID.randomUUID().toString();
    }
}