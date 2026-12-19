package main

import (
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	coCreate   = windows.NewLazySystemDLL("ole32.dll").NewProc("CoCreateInstance")
	clsFactory = windows.GUID{Data1: 0x7AB36653, Data2: 0x1796, Data3: 0x484B, Data4: [8]byte{0xBD, 0xFA, 0xE7, 0x4F, 0x1D, 0xB7, 0xC1, 0xDC}}
	iidFactory = windows.GUID{Data1: 0x8E018A9D, Data2: 0x2415, Data3: 0x4677, Data4: [8]byte{0xBF, 0x08, 0x79, 0x4E, 0xA6, 0x1F, 0x94, 0xBB}}
)

type com struct{ vt *[16]uintptr }

func (o *com) call(n int, args ...uintptr) uintptr {
	r, _, _ := syscall.SyscallN(o.vt[n], append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)...)
	return r
}

func (o *com) release() { o.call(2) }

func (o *com) strings(n int, args ...uintptr) (out []string) {
	var list *com
	if r := o.call(n, append(args, uintptr(unsafe.Pointer(&list)))...); r > 1 || list == nil {
		return
	}
	defer list.release()
	for {
		var s *uint16
		if list.call(3, 1, uintptr(unsafe.Pointer(&s)), 0) != 0 {
			return
		}
		out = append(out, windows.UTF16PtrToString(s))
		windows.CoTaskMemFree(unsafe.Pointer(s))
	}
}

func spellFactory(fn func(*com) error) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := windows.CoInitializeEx(0, windows.COINIT_MULTITHREADED); err == nil || err == syscall.Errno(1) {
		defer windows.CoUninitialize()
	}
	var f *com
	if r, _, _ := coCreate.Call(uintptr(unsafe.Pointer(&clsFactory)), 0, 1, uintptr(unsafe.Pointer(&iidFactory)), uintptr(unsafe.Pointer(&f))); r != 0 || f == nil {
		return trErr("o corretor do Windows não está disponível")
	}
	defer f.release()
	return fn(f)
}

func speller(lang string, fn func(*com)) error {
	return spellFactory(func(f *com) error {
		tag, err := windows.UTF16PtrFromString(lang)
		if err != nil {
			return err
		}
		var s *com
		if r := f.call(5, uintptr(unsafe.Pointer(tag)), uintptr(unsafe.Pointer(&s))); r != 0 || s == nil {
			return trErr("o Windows não tem o corretor deste idioma")
		}
		defer s.release()
		fn(s)
		return nil
	})
}

func (a *App) SpellLangs() ([]string, error) {
	out := []string{}
	err := spellFactory(func(f *com) error { out = append(out, f.strings(3)...); return nil })
	return out, err
}

func (a *App) Spell(lang string, words []string) ([]string, error) {
	bad := []string{}
	err := speller(lang, func(s *com) {
		for _, w := range words {
			p, err := windows.UTF16PtrFromString(w)
			if err != nil {
				continue
			}
			var errs, one *com
			if s.call(4, uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(&errs))) != 0 || errs == nil {
				continue
			}
			if errs.call(3, uintptr(unsafe.Pointer(&one))) == 0 && one != nil {
				bad = append(bad, w)
				one.release()
			}
			errs.release()
		}
	})
	return bad, err
}

func (a *App) Suggest(lang, word string) ([]string, error) {
	out := []string{}
	err := speller(lang, func(s *com) {
		if p, err := windows.UTF16PtrFromString(word); err == nil {
			out = append(out, s.strings(5, uintptr(unsafe.Pointer(p)))...)
		}
	})
	return out[:min(len(out), 6)], err
}
