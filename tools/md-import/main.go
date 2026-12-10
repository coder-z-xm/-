// md-import preprocesses UTF-8 Markdown without interpreting Markdown or cards.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxFileBytes = 512 * 1024
	maxTextBytes = 4 * 1024 * 1024
	maxPackBytes = 8 * 1024 * 1024
	maxFiles     = 100
	maxResults   = 1000
)

type entry struct {
	Filename     string `json:"filename"`
	RelativePath string `json:"relativePath"`
	Markdown     string `json:"markdown"`
	SourceSize   int    `json:"sourceSize"`
	Size         int    `json:"size"`
	SHA256       string `json:"sha256"`
}

type receipt struct {
	RelativePath string `json:"relativePath"`
	Status       string `json:"status"`
	Code         string `json:"code,omitempty"`
	Message      string `json:"message,omitempty"`
	DuplicateOf  string `json:"duplicateOf,omitempty"`
}

type summary struct {
	Scanned    int `json:"scanned"`
	Ready      int `json:"ready"`
	Rejected   int `json:"rejected"`
	Duplicates int `json:"duplicates"`
}

type bundle struct {
	SchemaVersion int       `json:"schemaVersion"`
	Files         []entry   `json:"files"`
	Results       []receipt `json:"results"`
	Summary       summary   `json:"summary"`
}

func readMarkdown(path, relative string, item fs.DirEntry) (entry, string) {
	if item.Type()&os.ModeSymlink != 0 {
		return entry{}, "symlink"
	}
	file, err := os.Open(path)
	if err != nil {
		return entry{}, "read-error"
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return entry{}, "read-error"
	}
	if info.Size() > maxFileBytes {
		return entry{}, "too-large"
	}
	data, err := io.ReadAll(io.LimitReader(file, maxFileBytes+1))
	if err != nil {
		return entry{}, "read-error"
	}
	if len(data) > maxFileBytes {
		return entry{}, "too-large"
	}
	if !utf8.Valid(data) {
		return entry{}, "invalid-utf8"
	}
	if bytes.IndexByte(data, 0) >= 0 {
		return entry{}, "binary-content"
	}
	text := strings.TrimLeft(string(data), "\ufeff")
	text = strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\r", "\n")
	if strings.TrimFunc(text, func(r rune) bool { return r == '\ufeff' || (unicode.IsSpace(r) && r != '\u0085') }) == "" {
		return entry{}, "empty"
	}
	digest := sha256.Sum256([]byte(text))
	return entry{
		Filename: item.Name(), RelativePath: relative, Markdown: text,
		SourceSize: len(data), Size: len([]byte(text)), SHA256: hex.EncodeToString(digest[:]),
	}, ""
}

func buildBundle(root string) (bundle, error) {
	pack := bundle{SchemaVersion: 1, Files: []entry{}, Results: []receipt{}}
	info, err := os.Stat(root)
	if err != nil || !info.IsDir() {
		return pack, fmt.Errorf("input must be a readable directory")
	}
	messages := map[string]string{
		"symlink": "Symbolic links are not followed", "read-error": "Cannot read this file",
		"too-large":    "Markdown exceeds 512 KiB; content was not truncated",
		"invalid-utf8": "Only valid UTF-8 is supported", "empty": "Empty Markdown",
		"binary-content": "NUL bytes are not supported", "invalid-path": "Invalid UTF-8 or unsafe relative path",
		"file-count": "Package already contains 100 files; split the input directory",
		"total-size": "Normalized Markdown total exceeds 4 MiB; split the input directory",
	}
	seen := map[string]string{}
	total := 0
	err = filepath.WalkDir(root, func(path string, item fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			// Errors never include absolute paths in the generated package.
			return fmt.Errorf("directory scan failed; check input permissions")
		}
		if item.IsDir() || !strings.EqualFold(filepath.Ext(item.Name()), ".md") {
			return nil
		}
		if len(pack.Results) >= maxResults {
			return fmt.Errorf("more than 1000 Markdown files; split the input directory")
		}
		relative, err := filepath.Rel(root, path)
		if err != nil {
			return fmt.Errorf("cannot compute a relative path")
		}
		relative = filepath.ToSlash(relative)
		code := ""
		var file entry
		if !utf8.ValidString(relative) || len(relative) > 1024 || strings.ContainsAny(relative, "\\:") || strings.ContainsFunc(relative, unicode.IsControl) {
			return fmt.Errorf("input contains an unsafe filename; rename it before packing")
		}
		file, code = readMarkdown(path, relative, item)
		if code == "" && len(pack.Files) >= maxFiles {
			code = "file-count"
		}
		if code == "" && total+file.Size > maxTextBytes {
			code = "total-size"
		}
		result := receipt{RelativePath: relative, Status: "rejected", Code: code, Message: messages[code]}
		if code == "" {
			result.Status = "ready"
			if previous, exists := seen[file.SHA256]; exists {
				result.DuplicateOf = previous
				result.Message = "Duplicate content retained as a separate file"
				pack.Summary.Duplicates++
			} else {
				seen[file.SHA256] = relative
			}
			total += file.Size
			pack.Files = append(pack.Files, file)
			pack.Summary.Ready++
		} else {
			pack.Summary.Rejected++
		}
		pack.Results = append(pack.Results, result)
		pack.Summary.Scanned++
		return nil
	})
	return pack, err
}

func writeBundle(output string, pack bundle) error {
	data, err := json.MarshalIndent(pack, "", "  ")
	if err != nil {
		return fmt.Errorf("cannot encode package")
	}
	data = append(data, '\n')
	if len(data) > maxPackBytes {
		return fmt.Errorf("JSON package exceeds 8 MiB; split the input directory")
	}
	// Write beside the destination, then rename; a failed write leaves no partial package.
	file, err := os.CreateTemp(filepath.Dir(output), ".md-import-*.tmp")
	if err != nil {
		return fmt.Errorf("cannot create output; check destination directory")
	}
	temp := file.Name()
	defer os.Remove(temp)
	_, writeErr := file.Write(data)
	closeErr := file.Close()
	if writeErr != nil || closeErr != nil {
		return fmt.Errorf("cannot finish writing package")
	}
	if err := os.Rename(temp, output); err != nil {
		return fmt.Errorf("cannot replace output file")
	}
	return nil
}

func run(args []string, stderr io.Writer) int {
	flags := flag.NewFlagSet("md-import", flag.ContinueOnError)
	flags.SetOutput(stderr)
	input := flags.String("input", ".", "directory to scan recursively for UTF-8 .md files")
	output := flags.String("output", "md-import.json", "output JSON package (destination directory must exist)")
	if err := flags.Parse(args); err != nil {
		if err == flag.ErrHelp {
			return 0
		}
		return 1
	}
	if flags.NArg() != 0 {
		fmt.Fprintln(stderr, "Unexpected arguments; use -input and -output")
		return 1
	}
	pack, err := buildBundle(*input)
	if err == nil {
		err = writeBundle(*output, pack)
	}
	if err != nil {
		fmt.Fprintln(stderr, err)
		return 1
	}
	fmt.Fprintf(stderr, "scanned=%d ready=%d rejected=%d duplicates=%d\n", pack.Summary.Scanned, pack.Summary.Ready, pack.Summary.Rejected, pack.Summary.Duplicates)
	if pack.Summary.Rejected > 0 {
		return 2
	}
	return 0
}

func main() { os.Exit(run(os.Args[1:], os.Stderr)) }
