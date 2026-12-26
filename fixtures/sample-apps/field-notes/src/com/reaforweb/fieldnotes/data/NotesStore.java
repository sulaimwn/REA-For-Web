package com.reaforweb.fieldnotes.data;

import android.content.ContentValues;
import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

public class NotesStore extends SQLiteOpenHelper {
    public NotesStore(Context context) {
        super(context, "field-notes.db", null, 1);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE notes (text TEXT)");
        db.execSQL("CREATE TABLE IF NOT EXISTS `tags` (name TEXT)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) {}

    public void add(String text) {
        ContentValues values = new ContentValues();
        values.put("text", text);
        getWritableDatabase().insert("notes", null, values);
    }
}
