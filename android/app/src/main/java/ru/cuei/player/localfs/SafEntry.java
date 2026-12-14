package ru.cuei.player.localfs;

/** Запись листинга SAF-каталога. */
public final class SafEntry {
    public final String documentId;
    public final String name;
    public final boolean isDirectory;

    /** Размер в байтах, 0 для каталогов и провайдеров без COLUMN_SIZE. */
    public final long size;

    public SafEntry(String documentId, String name, boolean isDirectory, long size) {
        this.documentId = documentId;
        this.name = name;
        this.isDirectory = isDirectory;
        this.size = size;
    }
}