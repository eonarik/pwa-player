package ru.cuei.player.localfs;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Сохранённые папки в SharedPreferences.
 *
 * Хранение принадлежит адаптеру (как и у FSA-адаптера): JS-слой знает только
 * opaque-ссылки, переживает перезапуск приложения.
 */
public final class SafStore {

    private static final String PREFS = "cuei_local_dirs";
    private static final String KEY_DIRS = "dirs";

    private final SharedPreferences prefs;

    public SafStore(Context context) {
        this.prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public List<SavedDir> saved() {
        List<SavedDir> result = new ArrayList<>();
        String raw = prefs.getString(KEY_DIRS, null);
        if (raw == null) {
            return result;
        }
        try {
            JSONArray array = new JSONArray(raw);
            for (int i = 0; i < array.length(); i++) {
                JSONObject item = array.getJSONObject(i);
                result.add(new SavedDir(
                        item.getString("name"),
                        item.getString("uri"),
                        item.optBoolean("writable", true)));
            }
        } catch (Exception ignored) {
            // Повреждённая запись не должна ронять приложение: начинаем с пустого списка.
        }
        return result;
    }

    public boolean save(SavedDir dir) {
        List<SavedDir> dirs = saved();
        for (SavedDir existing : dirs) {
            if (existing.name.equals(dir.name)) {
                return false;
            }
        }
        dirs.add(dir);
        write(dirs);
        return true;
    }

    public void forget(String name) {
        List<SavedDir> dirs = saved();
        dirs.removeIf(dir -> dir.name.equals(name));
        write(dirs);
    }

    public void clear() {
        prefs.edit().remove(KEY_DIRS).apply();
    }

    private void write(List<SavedDir> dirs) {
        JSONArray array = new JSONArray();
        try {
            for (SavedDir dir : dirs) {
                JSONObject item = new JSONObject();
                item.put("name", dir.name);
                item.put("uri", dir.uri);
                item.put("writable", dir.writable);
                array.put(item);
            }
        } catch (Exception ignored) {
            return;
        }
        prefs.edit().putString(KEY_DIRS, array.toString()).apply();
    }

    /** Сохранённая папка. */
    public static final class SavedDir {
        public final String name;
        public final String uri;
        public final boolean writable;

        public SavedDir(String name, String uri, boolean writable) {
            this.name = name;
            this.uri = uri;
            this.writable = writable;
        }
    }
}