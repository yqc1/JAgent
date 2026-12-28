package dev.jagent.tools;

import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.Objects;

/** Recheck the host's original directory or executable after waiting for user input. */
record LocalPath(Path path, BasicFileAttributes initial) {
    static LocalPath directory(Path location) throws IOException {
        Path path = location.toRealPath();
        var meta = attributes(path);
        if (!meta.isDirectory()) throw new IOException("Expected workspace directory");
        return new LocalPath(path, meta);
    }

    static LocalPath executable(Path program, Path root) throws IOException {
        Path path = program.toRealPath();
        var meta = attributes(path);
        if (!program.isAbsolute() || !meta.isRegularFile() || !Files.isExecutable(path) || path.startsWith(root))
            throw new IllegalArgumentException("Choose an installed program outside the workspace");
        return new LocalPath(path, meta);
    }

    private static BasicFileAttributes attributes(Path path) throws IOException {
        if (!path.equals(path.toRealPath())) throw changed();
        return Files.readAttributes(path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
    }

    void check() throws IOException {
        var now = attributes(path);
        if (initial.isDirectory() != now.isDirectory() || initial.isRegularFile() != now.isRegularFile()
                || !Objects.equals(initial.fileKey(), now.fileKey())
                || (initial.fileKey() == null && !initial.creationTime().equals(now.creationTime()))
                || (initial.isRegularFile() && (!initial.lastModifiedTime().equals(now.lastModifiedTime())
                   || initial.size() != now.size() || !Files.isExecutable(path)))) throw changed();
    }

    private static IOException changed() {
        return new IOException("工作目录或程序已变化，请重新选择目录并核对操作。");
    }
}
