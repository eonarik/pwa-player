package ru.cuei.player.localfs;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import java.util.ArrayList;
import java.util.List;

/**
 * Операции над SAF-деревом: листинг, прохождение относительного пути, создание
 * каталогов и файлов, удаление.
 *
 * Листинг идёт одним курсором на каталог через
 * {@code buildChildDocumentsUriUsingTree}: DocumentFile.listFiles() обходит
 * дерево по запросу на каждый документ и не годится для больших библиотек.
 */
public final class SafTree {

    private static final String[] CHILD_COLUMNS = new String[] {
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_MIME_TYPE,
        DocumentsContract.Document.COLUMN_SIZE,
    };

    private final Context context;

    public SafTree(Context context) {
        this.context = context.getApplicationContext();
    }

    /**
     * documentId корня SAF-дерева по uri.
     *
     * В SharedPreferences корень хранится только uri, но ссылка для JS-слоя
     * обязана нести documentId: без него токен не проходит проверку адаптера.
     * Повреждённый uri даёт пустую строку.
     */
    public String treeDocumentId(String treeUri) {
        try {
            String documentId = DocumentsContract.getTreeDocumentId(Uri.parse(treeUri));
            return documentId == null ? "" : documentId;
        } catch (Exception ignored) {
            return "";
        }
    }

    /** Имя каталога по uri из диалога выбора папки. */
    public String treeName(String treeUri) {
        String treeDocumentId = DocumentsContract.getTreeDocumentId(Uri.parse(treeUri));
        String fromQuery = queryDocumentName(treeUri, treeDocumentId,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME);
        if (fromQuery != null) {
            return fromQuery;
        }
        int separator = treeDocumentId.lastIndexOf(':');
        return treeDocumentId.substring(separator + 1);
    }

    /** Непосредственные дети каталога, одним курсором. */
    public List<SafEntry> list(String treeUri, String parentDocumentId) {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(
                Uri.parse(treeUri), parentDocumentId);

        List<SafEntry> entries = new ArrayList<>();
        try (Cursor cursor = context.getContentResolver().query(
                childrenUri, CHILD_COLUMNS, null, null, null)) {
            if (cursor == null) {
                return entries;
            }
            int idIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID);
            int nameIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
            int mimeIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_MIME_TYPE);
            int sizeIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_SIZE);

            while (cursor.moveToNext()) {
                String mime = cursor.getString(mimeIndex);
                entries.add(new SafEntry(
                        cursor.getString(idIndex),
                        cursor.getString(nameIndex),
                        DocumentsContract.Document.MIME_TYPE_DIR.equals(mime),
                        cursor.isNull(sizeIndex) ? 0L : cursor.getLong(sizeIndex)));
            }
        }
        return entries;
    }

    /** Проходит путь, создавая каталоги. Возвращает documentId последнего каталога. */
    public String ensurePath(String treeUri, String startDocumentId, String[] segments) {
        String current = startDocumentId;
        for (String segment : segments) {
            current = ensureChild(treeUri, current, segment, true);
        }
        return current;
    }

    /** Проходит путь без создания. Возвращает documentId или null, если пути нет. */
    public String findPath(String treeUri, String startDocumentId, String[] segments) {
        String current = startDocumentId;
        for (String segment : segments) {
            current = findChild(treeUri, current, segment);
            if (current == null) {
                return null;
            }
        }
        return current;
    }

    /** Создаёт файл и возвращает его documentId. */
    public String createFile(String treeUri, String parentDocumentId, String name, String mimeType) {
        return insertChild(treeUri, parentDocumentId, name, mimeType);
    }

    /** Находит файл по относительному пути внутри каталога. */
    public String findFile(String treeUri, String parentDocumentId, String[] segments) {
        String fileName = segments[segments.length - 1];
        String parent = segments.length == 1
                ? parentDocumentId
                : findPath(treeUri, parentDocumentId, slice(segments));
        if (parent == null) {
            return null;
        }
        return findChild(treeUri, parent, fileName);
    }

    /** Удаляет документ по documentId. */
    public void delete(String treeUri, String documentId) {
        context.getContentResolver().delete(
                DocumentsContract.buildDocumentUriUsingTree(Uri.parse(treeUri), documentId),
                null, null);
    }

    /** Uri документа внутри дерева. */
    public Uri documentUri(String treeUri, String documentId) {
        return DocumentsContract.buildDocumentUriUsingTree(Uri.parse(treeUri), documentId);
    }

    private String ensureChild(String treeUri, String parentDocumentId, String name, boolean asDirectory) {
        SafEntry existing = findChildEntry(treeUri, parentDocumentId, name);
        if (existing != null) {
            return existing.documentId;
        }
        String mimeType = asDirectory
                ? DocumentsContract.Document.MIME_TYPE_DIR
                : "application/octet-stream";
        return insertChild(treeUri, parentDocumentId, name, mimeType);
    }

    private String findChild(String treeUri, String parentDocumentId, String name) {
        SafEntry entry = findChildEntry(treeUri, parentDocumentId, name);
        return entry == null ? null : entry.documentId;
    }

    private SafEntry findChildEntry(String treeUri, String parentDocumentId, String name) {
        for (SafEntry entry : list(treeUri, parentDocumentId)) {
            if (entry.name.equals(name)) {
                return entry;
            }
        }
        return null;
    }

    private String insertChild(String treeUri, String parentDocumentId, String name, String mimeType) {
        ContentValues values = new ContentValues();
        values.put(DocumentsContract.Document.COLUMN_DISPLAY_NAME, name);
        values.put(DocumentsContract.Document.COLUMN_MIME_TYPE, mimeType);

        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(
                Uri.parse(treeUri), parentDocumentId);
        Uri created = context.getContentResolver().insert(childrenUri, values);
        if (created == null) {
            throw new IllegalStateException("SAF: не удалось создать документ " + name);
        }
        return DocumentsContract.getDocumentId(created);
    }

    private String queryDocumentName(String treeUri, String documentId, String column) {
        Uri documentUri = DocumentsContract.buildDocumentUriUsingTree(Uri.parse(treeUri), documentId);
        try (Cursor cursor = context.getContentResolver()
                .query(documentUri, new String[] { column }, null, null, null)) {
            if (cursor == null || !cursor.moveToFirst()) {
                return null;
            }
            return cursor.getString(0);
        }
    }

    private static String[] slice(String[] segments) {
        String[] head = new String[segments.length - 1];
        System.arraycopy(segments, 0, head, 0, head.length);
        return head;
    }
}