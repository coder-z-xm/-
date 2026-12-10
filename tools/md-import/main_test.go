package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func put(t *testing.T, root, relative string, data []byte) {
	t.Helper()
	path := filepath.Join(root, relative)
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
}

func TestNormalizationCardsChinesePathsAndDuplicates(t *testing.T) {
	root := t.TempDir()
	card := "# 交互卡片\n\n```zhixu-card\n{\"id\":\"demo\",\"type\":\"quad\",\"params\":{\"a\":1}}\n```\n\n:::zhixu-card demo\n"
	put(t, root, "第一章/公式.md", []byte("\ufeff"+strings.ReplaceAll(card, "\n", "\r\n")))
	put(t, root, "第二章/重复.MD", []byte(strings.ReplaceAll(card, "\n", "\r")))
	put(t, root, "忽略.txt", []byte("not Markdown"))
	pack, err := buildBundle(root)
	if err != nil {
		t.Fatal(err)
	}
	if pack.Summary != (summary{Scanned: 2, Ready: 2, Duplicates: 1}) {
		t.Fatalf("summary: %+v", pack.Summary)
	}
	digest := sha256.Sum256([]byte(card))
	for _, file := range pack.Files {
		if file.Markdown != card || file.SHA256 != hex.EncodeToString(digest[:]) || file.Size != len([]byte(card)) {
			t.Fatalf("normalization changed Markdown/card syntax: %+v", file)
		}
		if filepath.IsAbs(file.RelativePath) || strings.Contains(file.RelativePath, "\\") {
			t.Fatalf("non-portable path: %s", file.RelativePath)
		}
	}
	if pack.Results[1].DuplicateOf != pack.Files[0].RelativePath || len(pack.Files) != 2 {
		t.Fatal("duplicate content must be reported and retained")
	}
	data, _ := json.Marshal(pack)
	for _, forbidden := range []string{"ownerId", "published", "noteId", "account", root} {
		if bytes.Contains(data, []byte(forbidden)) {
			t.Fatalf("package contains forbidden metadata: %s", forbidden)
		}
	}
}

func TestEmptyInvalidUTF8BinaryAndOversizeAreExplicitlyRejected(t *testing.T) {
	root := t.TempDir()
	put(t, root, "empty.md", []byte("\ufeff \r\n\t"))
	put(t, root, "invalid.md", []byte{0xff, 0xfe, 0x81})
	put(t, root, "binary.md", []byte{'a', 0, 'b'})
	put(t, root, "huge.md", bytes.Repeat([]byte("x"), maxFileBytes+1))
	put(t, root, "good.md", []byte("正文"))
	pack, err := buildBundle(root)
	if err != nil {
		t.Fatal(err)
	}
	codes := map[string]string{}
	for _, result := range pack.Results {
		codes[result.RelativePath] = result.Code
	}
	for name, code := range map[string]string{"empty.md": "empty", "invalid.md": "invalid-utf8", "binary.md": "binary-content", "huge.md": "too-large"} {
		if codes[name] != code {
			t.Fatalf("%s: got %s, want %s", name, codes[name], code)
		}
	}
	if pack.Summary.Ready != 1 || pack.Summary.Rejected != 4 || pack.Files[0].Markdown != "正文" {
		t.Fatalf("unexpected partial package: %+v", pack.Summary)
	}
}

func TestFileCountAndTotalBytesNeverSilentlyDropFiles(t *testing.T) {
	t.Run("count", func(t *testing.T) {
		root := t.TempDir()
		for i := 0; i < maxFiles+1; i++ {
			put(t, root, strings.Repeat("a", i+1)+".md", []byte("text"))
		}
		pack, err := buildBundle(root)
		if err != nil || len(pack.Results) != maxFiles+1 || len(pack.Files) != maxFiles || pack.Results[maxFiles].Code != "file-count" {
			t.Fatalf("count limit: %+v, %v", pack.Summary, err)
		}
	})
	t.Run("total", func(t *testing.T) {
		root := t.TempDir()
		for i := 0; i < 9; i++ {
			put(t, root, strings.Repeat("a", i+1)+".md", bytes.Repeat([]byte("x"), maxFileBytes))
		}
		pack, err := buildBundle(root)
		if err != nil || len(pack.Files) != 8 || pack.Summary.Rejected != 1 || pack.Results[8].Code != "total-size" {
			t.Fatalf("total limit: %+v, %v", pack.Summary, err)
		}
	})
}

func TestCLIExitCodesAndJSONOutput(t *testing.T) {
	root := t.TempDir()
	put(t, root, "ordinary.md", []byte("# 普通 Markdown\n\n正文\n"))
	output := filepath.Join(t.TempDir(), "pack.json")
	var log bytes.Buffer
	if code := run([]string{"-input", root, "-output", output}, &log); code != 0 {
		t.Fatalf("code=%d %s", code, log.String())
	}
	data, err := os.ReadFile(output)
	var pack bundle
	if err != nil || json.Unmarshal(data, &pack) != nil || pack.SchemaVersion != 1 || len(pack.Files) != 1 {
		t.Fatal("CLI did not write a versioned package")
	}
	put(t, root, "empty.md", nil)
	if code := run([]string{"-input", root, "-output", output}, &log); code != 2 {
		t.Fatalf("partial success must return 2, got %d: %s", code, log.String())
	}
	if code := run([]string{"-input", filepath.Join(root, "missing"), "-output", output}, &log); code != 1 {
		t.Fatalf("fatal input error must return 1, got %d", code)
	}
	if code := run([]string{"-help"}, &log); code != 0 {
		t.Fatal("help must succeed")
	}
	if code := run([]string{"unexpected"}, &log); code != 1 {
		t.Fatal("positional input must not be silently ignored")
	}
}

func TestPackageEncodingLimitLeavesExistingOutputUntouched(t *testing.T) {
	output := filepath.Join(t.TempDir(), "existing.json")
	if err := os.WriteFile(output, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	pack := bundle{Files: []entry{{Markdown: strings.Repeat("\u0001", 2*1024*1024)}}}
	if err := writeBundle(output, pack); err == nil || !strings.Contains(err.Error(), "8 MiB") {
		t.Fatalf("escaped JSON must respect total package limit: %v", err)
	}
	data, _ := os.ReadFile(output)
	if string(data) != "original" {
		t.Fatal("failed output replaced an existing file")
	}
}

func TestSymlinkIsNotRead(t *testing.T) {
	root := t.TempDir()
	external := filepath.Join(t.TempDir(), "outside.md")
	if err := os.WriteFile(external, []byte("outside"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(external, filepath.Join(root, "link.md")); err != nil {
		t.Skip("OS does not permit test symlinks")
	}
	pack, err := buildBundle(root)
	if err != nil || len(pack.Files) != 0 || pack.Results[0].Code != "symlink" {
		t.Fatalf("symlink should be reported without reading target: %v", err)
	}
}
