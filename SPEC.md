# SPEC.md — API Uptime & Website Health Monitor (Anime Companion)

> **Fungsi dokumen:** blueprint pribadi saat menulis kode dari nol **dan** kamus referensi istilah jaringan/backend.
> **Aturan dokumen:** hanya spesifikasi (kontrak data, tabel, diagram teks, glosarium). Tidak ada kode implementasi.
> **Versi:** 1.0 · **Bahasa:** Indonesia · **Tanggal:** 7 Desember 2026

---

## Daftar Isi

0. [Ringkasan Proyek](#0-ringkasan-proyek)
1. [System Architecture & Network Flow](#1-system-architecture--network-flow)
2. [Directory Structure](#2-directory-structure)
3. [REST API Contract](#3-rest-api-contract)
4. [Frontend State & Asset Mapping](#4-frontend-state--asset-mapping)
5. [Development Milestones & Glossary](#5-development-milestones--glossary)
6. [Lampiran: Referensi Cepat, Edge Case, Ide Lanjutan](#6-lampiran)

---

## 0. Ringkasan Proyek

| Item | Nilai |
|---|---|
| Nama | API Uptime & Website Health Monitor dengan Karakter Status |
| Tujuan | Mengecek status HTTP dan latency dari daftar URL, lalu menampilkan hasilnya lewat ekspresi karakter anime |
| Frontend | React + Vite (SPA) |
| Backend | Node.js (LTS terbaru, minimal 18 agar `fetch` bawaan tersedia) + Express |
| Penyimpanan | Variabel in-memory di proses backend (**hilang saat server restart**) |
| Port default | Frontend `5173` · Backend `3000` |
| Target yang dipantau | `localhost` (server lokal) dan web publik (`http`/`https`) |

**Fitur inti (in-scope)**

- Menambah, melihat, dan menghapus target URL.
- Mengecek satu target secara manual (tombol "Check") dan menyimpan hasil terakhirnya.
- Memetakan hasil cek menjadi ekspresi karakter: `happy`, `normal`, `panic`.

**Di luar scope versi 1.0**

- Database, autentikasi/login, pengecekan terjadwal otomatis di backend, notifikasi, multi-user.

**Prinsip desain (dipegang selama coding)**

1. **Backend hanya melaporkan fakta** (status code, latency, alasan gagal). **Backend tidak tahu soal karakter anime.**
2. **Frontend yang menerjemahkan fakta menjadi ekspresi** (lihat Bagian 4). Ekspresi tidak disimpan, melainkan *dihitung ulang* dari data.
3. **Target mati/lambat bukan error API.** Kalau target `DOWN`, endpoint `check` tetap menjawab sukses (`200`) dengan isi `state: "DOWN"`.

---

## 1. System Architecture & Network Flow

### 1.1 Diagram Alur

```
 [ BROWSER — React (Vite) ]            http://localhost:5173    ← Origin A
            │  ▲
 (1) fetch  │  │ (6) JSON response
 /api/...   │  │ (+ header CORS)
            ▼  │
 [ EXPRESS BACKEND ]                   http://localhost:3000    ← Origin B
   Peran A: SERVER → menerima request dari React
   Peran B: CLIENT → mengirim request ke Target URL
            │  ▲
 (2) middleware → route → controller
 (3) GET <target.url>   │  │ (4) response + status code
            ▼  │
 [ TARGET URL ]   http://localhost:8080/health   atau   https://situs-publik.com
```

Langkah (5): setelah menerima (4), backend **menghitung latency**, **mengklasifikasi status**, lalu **menyimpan `lastCheck` di memori** sebelum membalas React di langkah (6).
Langkah (7): React menghitung ekspresi karakter dari data JSON dan merender gambar.

### 1.2 Peran Express: Server sekaligus HTTP Client

| Peran | Arah | Apa yang terjadi | Kapan dipakai |
|---|---|---|---|
| **Server** | Masuk (inbound) | Express `listen` di port `3000`, menerima request dari browser, menjalankan middleware lalu route handler | Semua endpoint `/api/targets...` |
| **HTTP Client** | Keluar (outbound) | Express yang mengirim request ke Target URL dan menunggu respons | Hanya di `POST /api/targets/:id/check` |

### 1.3 Kenapa pengecekan dilakukan di backend, bukan langsung dari React?

| Alasan | Penjelasan |
|---|---|
| **CORS** | Browser memblokir `fetch` lintas origin ke target yang tidak mengirim header `Access-Control-Allow-Origin`. Request server-ke-server **tidak terkena CORS**. |
| **Akses jaringan** | Backend bisa menjangkau target yang hanya terbuka di mesin/jaringan yang sama dengan backend, tanpa dibatasi aturan browser. |
| **Hasil konsisten** | Latency diukur dari satu titik (backend), bukan dari tiap browser. Catatan: angka latency = jarak **backend → target**, bukan **user → target**. |

### 1.4 CORS (Cross-Origin Resource Sharing)

**Origin = skema + host + port.** `http://localhost:5173` dan `http://localhost:3000` **berbeda origin** karena port-nya berbeda, jadi request React → Express adalah *cross-origin*.

| Pengaturan CORS | Nilai |
|---|---|
| Origin yang diizinkan | `http://localhost:5173` (dari env `CORS_ORIGIN`) |
| Method yang diizinkan | `GET`, `POST`, `DELETE`, `OPTIONS` |
| Header request yang diizinkan | `Content-Type`, `Accept` |
| Credentials (cookie) | Tidak dipakai |
| Preflight cache (`Access-Control-Max-Age`) | 600 detik (opsional) |

**Alur preflight** (terjadi untuk `POST` dengan `Content-Type: application/json`, karena bukan "simple request"):

1. Browser mengirim `OPTIONS /api/targets` + header `Origin`, `Access-Control-Request-Method: POST`, `Access-Control-Request-Headers: content-type`.
2. Express menjawab `204 No Content` + header `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods`, `Access-Control-Allow-Headers`.
3. Kalau diizinkan, browser baru mengirim request `POST` yang sebenarnya.
4. Kalau tidak diizinkan, browser **membuang respons** dan console menampilkan error CORS. Server sebenarnya tetap menerima request-nya, tetapi JavaScript tidak boleh membaca jawabannya.

> **Ciri khas error CORS:** di tab Network request terlihat sampai ke server, tetapi di console muncul "blocked by CORS policy" dan `fetch` melempar `TypeError`.

### 1.5 HTTP Lifecycle: satu siklus `POST /api/targets/:id/check`

| # | Tahap | Pelaku | Keterangan |
|---|---|---|---|
| 1 | DNS lookup | Browser | `localhost` → `127.0.0.1` |
| 2 | TCP connection | Browser ↔ Express | Tersambung ke port `3000` (proses `listen`) |
| 3 | Preflight `OPTIONS` (jika perlu) | Browser ↔ Express | Lihat 1.4 |
| 4 | Request dikirim | Browser | Request line + headers (+ body kalau ada) |
| 5 | Middleware chain | Express | CORS → body parser → logger |
| 6 | Route matching | Express | Mencocokkan `POST` + `/api/targets/:id/check`, mengisi Route Params |
| 7 | Controller | Express | Ambil target dari store, panggil checker |
| 8 | **Request keluar** | Express → Target | Peran HTTP Client: DNS + TCP (+ TLS untuk `https`) + kirim `GET` |
| 9 | Respons target | Target → Express | Status code + headers; body dibuang (tidak dibaca) |
| 10 | Klasifikasi & simpan | Express | Hitung latency, tentukan `state`, simpan `lastCheck` |
| 11 | Respons dikirim | Express → Browser | Status code + headers + body JSON |
| 12 | Render | React | Update state, ekspresi karakter ikut berubah |

### 1.6 Middleware Pipeline (urutan itu penting!)

| Urutan | Middleware | Tugas | Jika gagal |
|---|---|---|---|
| 1 | CORS | Menambah header `Access-Control-*`, menjawab preflight | Browser memblokir |
| 2 | JSON body parser | Mengubah body `application/json` menjadi objek yang bisa dibaca handler | `400 INVALID_JSON` |
| 3 | Request logger | Mencatat `METHOD URL status durasi` ke console | — |
| 4 | Router `/api/targets` | Mencocokkan route + validasi (`validateTarget` khusus `POST`) | `400` / `404` |
| 5 | Not-found handler | Menangkap URL yang tidak cocok route mana pun | `404 ROUTE_NOT_FOUND` |
| 6 | Error handler | Menangkap error yang dilempar dari mana saja, membalas format error seragam | `500 INTERNAL_ERROR` |

> Middleware adalah fungsi yang dijalankan **berurutan** di antara request masuk dan respons keluar. Tiap middleware boleh (a) mengubah request/response, (b) mengakhiri siklus dengan membalas, atau (c) meneruskan ke berikutnya lewat `next()`. Error handler dikenali dari **empat parameter** `(err, req, res, next)` dan harus dipasang **paling akhir**.

### 1.7 Konfigurasi (Environment)

| Variabel | Lokasi | Default | Fungsi |
|---|---|---|---|
| `PORT` | backend `.env` | `3000` | Port yang di-`listen` |
| `CORS_ORIGIN` | backend `.env` | `http://localhost:5173` | Origin frontend yang diizinkan |
| `CHECK_TIMEOUT_MS` | backend `.env` | `5000` | Batas tunggu respons target |
| `CHECK_MAX_REDIRECTS` | backend `.env` | `5` | Batas redirect yang diikuti |
| `VITE_API_BASE_URL` | frontend `.env` | `http://localhost:3000` | Alamat dasar API (**wajib berawalan `VITE_`** agar terbaca di browser) |

### 1.8 Model Data (in-memory)

**Entity `Target`**

| Field | Tipe | Wajib | Keterangan |
|---|---|---|---|
| `id` | integer | ya | Auto-increment mulai dari 1, **tidak dipakai ulang** setelah dihapus |
| `name` | string | ya | Nama tampilan, 1–50 karakter (setelah di-trim) |
| `url` | string | ya | URL lengkap `http://` atau `https://`, maks 2048 karakter |
| `createdAt` | string (ISO 8601 UTC) | ya | Waktu target dibuat |
| `lastCheck` | `CheckResult` atau `null` | ya | `null` jika belum pernah dicek |

**Entity `CheckResult`**

| Field | Tipe | Keterangan |
|---|---|---|
| `state` | enum | `UP` · `CLIENT_ERROR` · `SERVER_ERROR` · `DOWN` |
| `statusCode` | integer atau `null` | Status code HTTP dari **target**; `null` jika tidak ada respons (`DOWN`) |
| `latencyMs` | integer atau `null` | Waktu dari request dikirim sampai **header respons diterima**, dibulatkan ke ms; `null` jika `DOWN` |
| `errorReason` | enum atau `null` | Alasan `DOWN` (tabel 1.9); `null` jika ada respons |
| `checkedAt` | string (ISO 8601 UTC) | Waktu pengecekan selesai |

**Aturan klasifikasi `state`**

| Kondisi hasil pengecekan | `state` | `statusCode` | `latencyMs` | `errorReason` |
|---|---|---|---|---|
| Respons `2xx` | `UP` | angka | angka | `null` |
| Respons `4xx` (contoh `404`) | `CLIENT_ERROR` | angka | angka | `null` |
| Respons `5xx` (contoh `500`) | `SERVER_ERROR` | angka | angka | `null` |
| Tidak ada respons (gagal koneksi, timeout, DNS gagal, dst.) | `DOWN` | `null` | `null` | lihat 1.9 |
| Respons `3xx` setelah batas redirect tercapai | `DOWN` | `null` | `null` | `TOO_MANY_REDIRECTS` |

**Karakteristik penyimpanan**

| Variabel (konseptual) | Isi | Catatan |
|---|---|---|
| `targets` | Array berisi `Target` | Sumber kebenaran tunggal di backend |
| `nextId` | Integer counter | Naik 1 setiap `POST` sukses |

### 1.9 Klasifikasi Kegagalan Koneksi (`errorReason`)

| `errorReason` | Penyebab umum | Kode error sistem (acuan) |
|---|---|---|
| `CONNECTION_REFUSED` | Server target mati atau port salah | `ECONNREFUSED` |
| `DNS_NOT_FOUND` | Domain salah ketik atau tidak ada | `ENOTFOUND` |
| `TIMEOUT` | Target tidak menjawab dalam `CHECK_TIMEOUT_MS` | pembatalan oleh timeout (abort) |
| `TLS_ERROR` | Sertifikat HTTPS kedaluwarsa atau tidak valid | `CERT_*`, `ERR_TLS_*` |
| `TOO_MANY_REDIRECTS` | Redirect melebihi `CHECK_MAX_REDIRECTS` | — |
| `NETWORK_ERROR` | Fallback untuk semua kegagalan lain | lainnya |

### 1.10 Catatan Keamanan & Batasan

- Backend ini **mengirim request ke URL apa pun yang dimasukkan user**. Ini risiko **SSRF** (Server-Side Request Forgery) kalau dipublikasikan. **Untuk pemakaian pribadi/lokal, ini aman. Jangan di-deploy publik tanpa pembatasan.**
- Hanya skema `http` dan `https` yang diterima (tolak `file://`, `ftp://`, dan sejenisnya).
- Body respons target **tidak dibaca** (hemat memori, cukup status dan header).
- Data hilang saat restart. Ini **disengaja** (tanpa database).
- Semua waktu disimpan dalam **UTC ISO 8601**; konversi ke zona lokal dilakukan di frontend.

---

## 2. Directory Structure

```
uptime-monitor/
├── SPEC.md
├── README.md
├── backend/
│   ├── package.json
│   ├── .env                          # PORT, CORS_ORIGIN, CHECK_TIMEOUT_MS, CHECK_MAX_REDIRECTS
│   └── src/
│       ├── server.js                 # entry point: import app, panggil listen(PORT)
│       ├── app.js                    # merakit middleware + router (TANPA listen)
│       ├── config.js                 # membaca env + nilai default
│       ├── store.js                  # array targets + counter id (in-memory)
│       ├── routes/
│       │   └── targets.routes.js     # peta: Method + URL → handler
│       ├── controllers/
│       │   └── targets.controller.js # logika tiap endpoint (req → res)
│       ├── services/
│       │   └── checker.service.js    # HTTP client: kirim GET ke target, ukur latency, klasifikasi
│       └── middleware/
│           ├── validateTarget.js     # validasi body POST /api/targets
│           ├── notFound.js           # 404 ROUTE_NOT_FOUND
│           └── errorHandler.js       # 500 + format error seragam
└── frontend/
    ├── package.json
    ├── vite.config.js
    ├── index.html
    ├── .env                          # VITE_API_BASE_URL
    ├── public/
    │   └── characters/
    │       ├── happy.png
    │       ├── normal.png
    │       └── panic.png
    └── src/
        ├── main.jsx                  # titik masuk React
        ├── App.jsx                   # state utama + orkestrasi
        ├── constants.js              # ambang latency, label, warna
        ├── api/
        │   └── client.js             # pembungkus fetch ke backend
        ├── utils/
        │   └── statusMapper.js       # fungsi murni: CheckResult → ekspresi
        └── components/
            ├── Header.jsx            # judul + karakter ringkasan (summary)
            ├── TargetForm.jsx        # form tambah target
            ├── TargetList.jsx        # daftar kartu
            ├── TargetCard.jsx        # satu target + tombol Check/Delete
            ├── StatusBadge.jsx       # label status berwarna
            └── CharacterAvatar.jsx   # <img> karakter sesuai ekspresi
```

| Berkas | Satu tanggung jawab |
|---|---|
| `server.js` vs `app.js` | `app.js` = *apa* aplikasinya; `server.js` = *menyalakannya* (`listen`). Pemisahan ini memudahkan testing |
| `routes` vs `controllers` | Routes = *peta alamat*; controllers = *isi pekerjaan* |
| `checker.service.js` | Satu-satunya tempat yang boleh mengirim request keluar |
| `store.js` | Satu-satunya tempat yang boleh menyentuh array `targets` |
| `statusMapper.js` | Satu-satunya tempat aturan "status → ekspresi" berada |
| `api/client.js` | Satu-satunya tempat yang boleh memanggil `fetch` ke backend |

> Gambar di `public/` diakses lewat path statis (`/characters/happy.png`), tanpa di-import.

---

## 3. REST API Contract

### 3.0 Konvensi Global

| Item | Nilai |
|---|---|
| Base URL (dev) | `http://localhost:3000` |
| Prefix | `/api` |
| Format data | JSON (`application/json; charset=utf-8`) |
| Resource utama | `targets` (kata benda jamak, huruf kecil) |
| Penamaan field JSON | `camelCase` |
| Format waktu | ISO 8601 UTC, contoh `2026-12-07T09:05:12.345Z` |
| Tipe `id` | Integer di JSON; di URL (Route Param) selalu tiba sebagai **string** dan harus dikonversi + divalidasi |

**Envelope respons seragam**

Sukses:

```json
{
  "success": true,
  "data": "… objek atau array, tergantung endpoint …"
}
```

Gagal:

```json
{
  "success": false,
  "error": {
    "code": "KODE_ERROR_MESIN",
    "message": "Pesan yang bisa dibaca manusia.",
    "details": []
  }
}
```

> `details` hanya terisi untuk `VALIDATION_ERROR`; di error lain bernilai `[]` atau boleh dihilangkan secara konsisten.

**Katalog kode error**

| `error.code` | HTTP Status | Kapan terjadi |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Body kosong atau field tidak memenuhi aturan |
| `INVALID_JSON` | 400 | Body bukan JSON yang valid (salah koma, kutip, dst.) |
| `INVALID_ID` | 400 | Route param `:id` bukan integer positif |
| `TARGET_NOT_FOUND` | 404 | Tidak ada target dengan `id` tersebut |
| `ROUTE_NOT_FOUND` | 404 | Method + URL tidak cocok route mana pun |
| `DUPLICATE_URL` | 409 | URL yang sama sudah terdaftar |
| `INTERNAL_ERROR` | 500 | Bug/error tak terduga di backend |

**Header respons umum**

| Header | Nilai | Keterangan |
|---|---|---|
| `Content-Type` | `application/json; charset=utf-8` | Kecuali `204` (tanpa body) |
| `Access-Control-Allow-Origin` | `http://localhost:5173` | Ditambahkan middleware CORS |
| `Cache-Control` | `no-store` | Opsional; hasil cek tidak boleh di-cache |

---

### 3.1 `GET /api/targets`

Mengambil seluruh daftar target beserta hasil cek terakhirnya.

| Item | Nilai |
|---|---|
| Method | `GET` |
| URL | `/api/targets` |
| Idempotent / Safe | Ya / Ya (tidak mengubah data) |
| Route Params | — |
| Query Params | — |
| Request Body | — (tidak ada) |

**Request Headers**

| Header | Wajib | Nilai |
|---|---|---|
| `Accept` | Disarankan | `application/json` |

**Response sukses — `200 OK`**

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "name": "Backend Lokal",
      "url": "http://localhost:8080/health",
      "createdAt": "2026-12-07T09:00:00.000Z",
      "lastCheck": {
        "state": "UP",
        "statusCode": 200,
        "latencyMs": 142,
        "errorReason": null,
        "checkedAt": "2026-12-07T09:05:12.345Z"
      }
    },
    {
      "id": 2,
      "name": "Situs Publik",
      "url": "https://example.com",
      "createdAt": "2026-12-07T09:01:30.000Z",
      "lastCheck": null
    }
  ]
}
```

> Daftar kosong tetap `200` dengan `"data": []`. **Bukan** `404`.

**Response gagal**

| Status | `error.code` | Kapan |
|---|---|---|
| `500` | `INTERNAL_ERROR` | Error tak terduga |

**Status codes endpoint ini:** `200`, `500`

---

### 3.2 `POST /api/targets`

Mendaftarkan target baru. `lastCheck` selalu `null` pada awalnya.

| Item | Nilai |
|---|---|
| Method | `POST` |
| URL | `/api/targets` |
| Idempotent / Safe | Tidak / Tidak (mengirim dua kali dengan URL sama memicu `409`) |
| Route Params | — |

**Request Headers**

| Header | Wajib | Nilai |
|---|---|---|
| `Content-Type` | **Ya** | `application/json` |
| `Accept` | Disarankan | `application/json` |

**Request Body (Payload)**

```json
{
  "name": "Backend Lokal",
  "url": "http://localhost:8080/health"
}
```

**Aturan validasi**

| Field | Aturan | Pesan error (contoh) |
|---|---|---|
| `name` | Wajib, string, 1–50 karakter setelah di-trim | "Nama wajib diisi (maks. 50 karakter)." |
| `url` | Wajib, string, maks 2048 karakter, dapat di-parse sebagai URL | "URL tidak valid." |
| `url` (skema) | Harus `http:` atau `https:` | "URL harus diawali http:// atau https://" |
| `url` (duplikat) | Tidak boleh sama dengan target yang sudah ada (bandingkan setelah dinormalisasi: trim + hapus `/` penutup) | "URL ini sudah terdaftar." |
| Field lain | Diabaikan | — |

**Response sukses — `201 Created`**

Header tambahan: `Location: /api/targets/3`

```json
{
  "success": true,
  "data": {
    "id": 3,
    "name": "Backend Lokal",
    "url": "http://localhost:8080/health",
    "createdAt": "2026-12-07T09:10:00.000Z",
    "lastCheck": null
  }
}
```

**Response gagal**

`400 Bad Request` — `VALIDATION_ERROR`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Data yang dikirim tidak valid.",
    "details": [
      { "field": "name", "message": "Nama wajib diisi (maks. 50 karakter)." },
      { "field": "url", "message": "URL harus diawali http:// atau https://" }
    ]
  }
}
```

`400 Bad Request` — `INVALID_JSON`

```json
{
  "success": false,
  "error": {
    "code": "INVALID_JSON",
    "message": "Body request bukan JSON yang valid.",
    "details": []
  }
}
```

`409 Conflict` — `DUPLICATE_URL`

```json
{
  "success": false,
  "error": {
    "code": "DUPLICATE_URL",
    "message": "URL ini sudah terdaftar.",
    "details": []
  }
}
```

**Status codes endpoint ini:** `201`, `400`, `409`, `500`

---

### 3.3 `POST /api/targets/:id/check`

Memicu pengecekan **satu** target sekarang juga. Backend mengirim request `GET` ke `target.url`, mengukur latency, mengklasifikasi hasilnya, menyimpannya sebagai `lastCheck`, lalu mengembalikan target yang sudah diperbarui.

| Item | Nilai |
|---|---|
| Method | `POST` (aksi yang mengubah data/memicu proses, bukan sekadar membaca) |
| URL | `/api/targets/:id/check` |
| Idempotent / Safe | Tidak / Tidak (setiap panggilan menimpa `lastCheck`) |
| Request Body | Tidak diperlukan (jika ada, diabaikan) |

**Route Params**

| Param | Tipe | Aturan |
|---|---|---|
| `:id` | integer positif | Tiba sebagai string, harus dikonversi ke angka. Bukan integer positif → `400 INVALID_ID` |

**Request Headers**

| Header | Wajib | Nilai |
|---|---|---|
| `Accept` | Disarankan | `application/json` |

**Perilaku checker (outbound request)**

| Parameter | Nilai |
|---|---|
| Method ke target | `GET` (bukan `HEAD`, karena sebagian server menolak `HEAD` dengan `405`) |
| Header ke target | `User-Agent: UptimeMonitor/1.0`, `Accept: */*` |
| Timeout | `CHECK_TIMEOUT_MS` (default 5000 ms) |
| Redirect | Diikuti sampai `CHECK_MAX_REDIRECTS` (default 5); status yang dipakai = status **akhir** |
| Titik ukur latency | Dari request dikirim → header respons diterima. Body respons dibuang |
| Sertifikat HTTPS tidak valid | Dianggap `DOWN` dengan `TLS_ERROR` |

> **Konsep kunci — dua status yang berbeda:**
> 1. **Status code respons API ini** (milik Express): `200` berarti *pengecekan berhasil dijalankan*.
> 2. **Status code target** (di dalam JSON `lastCheck.statusCode`): hasil pengecekan itu sendiri.
>
> Target yang `404`, `500`, atau mati **tetap menghasilkan `200`** dari endpoint ini. Hanya kegagalan di sisi *API kita* (id tidak ada, bug) yang memakai status error.

**Response sukses — `200 OK` (contoh 1: target sehat)**

```json
{
  "success": true,
  "data": {
    "id": 1,
    "name": "Backend Lokal",
    "url": "http://localhost:8080/health",
    "createdAt": "2026-12-07T09:00:00.000Z",
    "lastCheck": {
      "state": "UP",
      "statusCode": 200,
      "latencyMs": 142,
      "errorReason": null,
      "checkedAt": "2026-12-07T09:15:03.120Z"
    }
  }
}
```

**Response sukses — `200 OK` (contoh 2: target membalas 500)**

```json
{
  "success": true,
  "data": {
    "id": 2,
    "name": "Situs Publik",
    "url": "https://example.com/api",
    "createdAt": "2026-12-07T09:01:30.000Z",
    "lastCheck": {
      "state": "SERVER_ERROR",
      "statusCode": 500,
      "latencyMs": 380,
      "errorReason": null,
      "checkedAt": "2026-12-07T09:15:08.440Z"
    }
  }
}
```

**Response sukses — `200 OK` (contoh 3: target mati / timeout)**

```json
{
  "success": true,
  "data": {
    "id": 3,
    "name": "Server Lama",
    "url": "http://localhost:9999",
    "createdAt": "2026-12-07T09:10:00.000Z",
    "lastCheck": {
      "state": "DOWN",
      "statusCode": null,
      "latencyMs": null,
      "errorReason": "CONNECTION_REFUSED",
      "checkedAt": "2026-12-07T09:15:09.010Z"
    }
  }
}
```

**Response gagal**

`400 Bad Request` — `INVALID_ID` (contoh: `/api/targets/abc/check`)

```json
{
  "success": false,
  "error": {
    "code": "INVALID_ID",
    "message": "ID harus berupa bilangan bulat positif.",
    "details": []
  }
}
```

`404 Not Found` — `TARGET_NOT_FOUND`

```json
{
  "success": false,
  "error": {
    "code": "TARGET_NOT_FOUND",
    "message": "Target dengan id 99 tidak ditemukan.",
    "details": []
  }
}
```

**Status codes endpoint ini:** `200`, `400`, `404`, `500`

> Catatan: request ini bisa memakan waktu sampai `CHECK_TIMEOUT_MS`. Frontend wajib menampilkan *loading state* dan mencegah klik ganda pada target yang sama.

---

### 3.4 `DELETE /api/targets/:id`

Menghapus target (beserta `lastCheck`-nya) dari memori.

| Item | Nilai |
|---|---|
| Method | `DELETE` |
| URL | `/api/targets/:id` |
| Idempotent / Safe | Idempotent secara efek (hasil akhir sama), tetapi panggilan kedua mengembalikan `404` / Tidak aman |
| Request Body | — (tidak ada) |

**Route Params**

| Param | Tipe | Aturan |
|---|---|---|
| `:id` | integer positif | Bukan integer positif → `400 INVALID_ID` |

**Request Headers**

| Header | Wajib | Nilai |
|---|---|---|
| `Accept` | Disarankan | `application/json` |

**Response sukses — `204 No Content`**

- **Tanpa body** sama sekali dan tanpa header `Content-Type`.
- Di frontend: **jangan** memanggil parser JSON pada respons `204` (akan error karena body kosong). Cukup periksa bahwa status-nya `204`, lalu hapus item dari state.

**Response gagal**

| Status | `error.code` | Kapan |
|---|---|---|
| `400` | `INVALID_ID` | `:id` tidak valid |
| `404` | `TARGET_NOT_FOUND` | Target tidak ada (atau sudah terhapus) |
| `500` | `INTERNAL_ERROR` | Error tak terduga |

Body untuk `404` mengikuti format error seragam (lihat 3.3).

**Status codes endpoint ini:** `204`, `400`, `404`, `500`

---

### 3.5 Ringkasan Seluruh Endpoint

| Method | URL | Tujuan | Sukses | Gagal yang mungkin |
|---|---|---|---|---|
| `GET` | `/api/targets` | Daftar target + `lastCheck` | `200` | `500` |
| `POST` | `/api/targets` | Tambah target | `201` | `400`, `409`, `500` |
| `POST` | `/api/targets/:id/check` | Cek satu target sekarang | `200` | `400`, `404`, `500` |
| `DELETE` | `/api/targets/:id` | Hapus target | `204` | `400`, `404`, `500` |
| `OPTIONS` | `/api/*` | Preflight CORS (otomatis oleh middleware CORS) | `204` | — |

---

## 4. Frontend State & Asset Mapping

### 4.1 Aset Karakter

| Ekspresi | Berkas | URL di browser | Makna | Spesifikasi gambar |
|---|---|---|---|---|
| `happy` | `public/characters/happy.png` | `/characters/happy.png` | Semua sehat, respons cepat | PNG transparan, rasio sama, saran 256×256 px |
| `normal` | `public/characters/normal.png` | `/characters/normal.png` | Perlu perhatian / belum dicek / lambat / error klien | idem |
| `panic` | `public/characters/panic.png` | `/characters/panic.png` | Bermasalah: down, error server, sangat lambat | idem |

Atribut aksesibilitas: setiap `<img>` wajib punya teks alternatif, misalnya "Karakter terlihat senang" / "Karakter terlihat biasa saja" / "Karakter terlihat panik".

### 4.2 Konstanta (disimpan di `constants.js`, mudah diubah)

| Konstanta | Nilai default | Arti |
|---|---|---|
| `LATENCY_GOOD_MS` | `500` | Di bawah ini = cepat |
| `LATENCY_PANIC_MS` | `2000` | Di atas atau sama dengan ini = sangat lambat (walau status `200`) |

### 4.3 Aturan Pemetaan Hasil → Ekspresi

**Dievaluasi berurutan dari atas; aturan pertama yang cocok menang.**

| Prioritas | Kondisi (`lastCheck`) | Contoh status | Ekspresi | Label UI | Warna badge |
|---|---|---|---|---|---|
| 1 | `lastCheck` adalah `null` (belum pernah dicek) | — | `normal` | "Belum dicek" | abu-abu |
| 2 | `state = DOWN` | timeout, connection refused | `panic` | "Down" | merah |
| 3 | `state = SERVER_ERROR` (5xx) | `500`, `502`, `503` | `panic` | "Error server" | merah |
| 4 | `state = UP` dan `latencyMs ≥ LATENCY_PANIC_MS` | `200` dalam 2300 ms | `panic` | "Sangat lambat" | merah |
| 5 | `state = CLIENT_ERROR` (4xx) | `404`, `403`, `401` | `normal` | "Error klien" | kuning |
| 6 | `state = UP` dan `LATENCY_GOOD_MS ≤ latencyMs < LATENCY_PANIC_MS` | `200` dalam 800 ms | `normal` | "Lambat" | kuning |
| 7 | `state = UP` dan `latencyMs < LATENCY_GOOD_MS` | `200` dalam 142 ms | `happy` | "Sehat" | hijau |

**Tabel uji cepat (Input → Output yang diharapkan)**

| `state` | `statusCode` | `latencyMs` | Ekspresi |
|---|---|---|---|
| (lastCheck `null`) | — | — | `normal` |
| `UP` | 200 | 142 | `happy` |
| `UP` | 200 | 499 | `happy` |
| `UP` | 200 | 500 | `normal` |
| `UP` | 200 | 1999 | `normal` |
| `UP` | 200 | 2000 | `panic` |
| `CLIENT_ERROR` | 404 | 90 | `normal` |
| `SERVER_ERROR` | 500 | 380 | `panic` |
| `DOWN` | `null` | `null` | `panic` |

**Spesifikasi fungsi pemeta (`statusMapper.js`)**

| Aspek | Ketentuan |
|---|---|
| Input | Satu objek `lastCheck` atau `null` |
| Output | Salah satu dari tiga nilai: `happy`, `normal`, `panic` |
| Sifat | **Fungsi murni:** input sama selalu menghasilkan output sama, tanpa efek samping, tanpa akses jaringan atau state |
| Ekspresi disimpan di state? | **Tidak.** Selalu dihitung dari `lastCheck` (satu sumber kebenaran) |

### 4.4 Karakter Ringkasan di Header (Summary)

Aturan **worst-case wins**: ekspresi terburuk dari semua target.

| Kondisi daftar target | Ekspresi Header |
|---|---|
| Daftar kosong | `normal` |
| Ada minimal satu target `panic` | `panic` |
| Tidak ada `panic`, ada minimal satu `normal` (termasuk "belum dicek") | `normal` |
| Semua target `happy` | `happy` |

### 4.5 Bentuk State Frontend

| State | Tipe | Nilai awal | Keterangan |
|---|---|---|---|
| `targets` | array `Target` | `[]` | Cerminan data server |
| `listStatus` | `idle` · `loading` · `success` · `error` | `idle` | Status pengambilan daftar awal |
| `listError` | string atau `null` | `null` | Pesan jika `GET /api/targets` gagal |
| `checkingIds` | kumpulan `id` | kosong | Target yang sedang dicek (untuk spinner + disable tombol) |
| `form` | `{ name, url }` | string kosong | Nilai input form (*controlled input*) |
| `formError` | string atau `null` | `null` | Pesan validasi/penambahan |

**Derived (dihitung, tidak disimpan):** ekspresi tiap target, ekspresi ringkasan header, jumlah target per kategori.

### 4.6 Peristiwa UI → API → Perubahan State

| Peristiwa | Panggilan API | Efek ke state saat sukses | Saat gagal |
|---|---|---|---|
| Halaman pertama kali tampil | `GET /api/targets` | `targets` diisi, `listStatus = success` | `listStatus = error`, tampilkan pesan + tombol coba lagi |
| Submit form | `POST /api/targets` | Tambahkan item ke `targets`, kosongkan form | Tampilkan `error.message` (dan `details` per field) di `formError` |
| Klik "Check" | `POST /api/targets/:id/check` | Ganti item dengan `id` sama di `targets`; hapus `id` dari `checkingIds` | Hapus dari `checkingIds`, tampilkan pesan error di kartu |
| Klik "Delete" | `DELETE /api/targets/:id` | Hapus item dari `targets` | Tampilkan pesan error |
| (Opsional) Klik "Check All" | Satu `check` per target | Sama dengan "Check" | Gagal per-target tidak menghentikan yang lain |

### 4.7 Membedakan Tiga Macam "Gagal"

| Situasi | Apa yang dilihat frontend | Arti | Tindakan UI |
|---|---|---|---|
| **Backend mati / CORS salah / jaringan putus** | `fetch` melempar `TypeError`, tidak ada respons | Frontend tidak bisa bicara dengan Express | Banner: "Tidak bisa terhubung ke backend" |
| **Backend menolak request** | Respons `4xx`/`5xx` dengan `success: false` | Salah input / id tidak ada / bug | Tampilkan `error.message` |
| **Target bermasalah** | Respons `200`, `success: true`, `state` ≠ `UP` | Pengecekan **berhasil**, targetnya yang sakit | Ubah ekspresi karakter, **bukan** banner error |

### 4.8 Tampilan Kartu Target

| Elemen | Aturan |
|---|---|
| Latency | `"142 ms"`; jika `null` tampilkan `"—"` |
| Status code | Angka dari `statusCode`; jika `null` tampilkan alasan: `errorReason` diterjemahkan ke label manusiawi |
| Waktu cek | Dari `checkedAt`, ditampilkan dalam zona waktu lokal |
| Tombol "Check" | Nonaktif + spinner selama id ada di `checkingIds` |
| Karakter | Selama loading, **pertahankan ekspresi sebelumnya** agar tidak berkedip (jika belum ada, pakai `normal`) |
| Pesan karakter (opsional) | `happy`: "Semua aman!" · `normal`: "Hmm, perlu diperhatikan…" · `panic`: "Gawat, ada yang tumbang!" |

---

## 5. Development Milestones & Glossary

**Urutan wajib (tiap fase bergantung pada fase sebelumnya):**

```
 FASE 1 ───────► FASE 2 ───────► FASE 3 ───────► FASE 4
 Backend         Health          Frontend +      Pemetaan karakter,
 Foundation      Checker         Integrasi       polish, hardening
 (server+CRUD)   (HTTP client)   (CORS muncul)
```

---

### FASE 1 — Backend Foundation (Server + CRUD in-memory)

**Tujuan:** server Express hidup, bisa menerima request, dan mengelola daftar target di memori. **Belum ada frontend, belum ada pengecekan ke luar.**

**Deliverables**

- [ ] Server menyala dan `listen` di port dari env
- [ ] Middleware: JSON body parser, logger, not-found, error handler (CORS ditunda ke Fase 3)
- [ ] Store in-memory (`targets`, `nextId`)
- [ ] `GET /api/targets` (selalu `[]` di awal)
- [ ] `POST /api/targets` dengan validasi lengkap (3.2)
- [ ] `DELETE /api/targets/:id` dengan `204` (3.4)
- [ ] Format respons sukses/gagal seragam (3.0)

**Definition of Done (diuji dengan REST client seperti Postman/Bruno/Thunder Client, atau `curl`)**

| Uji | Hasil yang diharapkan |
|---|---|
| `GET /api/targets` saat kosong | `200`, `data: []` |
| `POST /api/targets` dengan body valid | `201`, ada `id`, header `Location` |
| `POST` dengan URL yang sama lagi | `409 DUPLICATE_URL` |
| `POST` tanpa header `Content-Type` JSON | `400 VALIDATION_ERROR` (body tidak terbaca) |
| `POST` dengan JSON rusak | `400 INVALID_JSON` |
| `DELETE /api/targets/1` | `204` tanpa body |
| `DELETE /api/targets/1` lagi | `404 TARGET_NOT_FOUND` |
| `DELETE /api/targets/abc` | `400 INVALID_ID` |
| `GET /api/xyz` | `404 ROUTE_NOT_FOUND` |
| Restart server lalu `GET` | Data kembali kosong (bukti in-memory) |

**Glosarium Fase 1**

| Istilah | Definisi singkat | Dipraktikkan di |
|---|---|---|
| **`listen`** | Perintah agar proses Node mulai "mendengarkan" koneksi masuk di sebuah port. Tanpa `listen`, aplikasi hanya objek yang tidak melayani siapa pun | `server.js` |
| **Port** | Nomor "pintu" (0–65535) di satu mesin. IP = alamat gedung, port = nomor ruangan | `PORT=3000` |
| **`localhost`** | Nama untuk mesin sendiri (`127.0.0.1`). Hanya bisa diakses dari komputer yang sama | Semua URL dev |
| **HTTP** | Protokol request–response: client meminta, server menjawab, lalu siklus selesai | Seluruh API |
| **HTTP Lifecycle** | Rangkaian tahap satu request: DNS → TCP → request → middleware → handler → response → render | Bagian 1.5 |
| **Request / Response** | Pesan yang dikirim client / dijawab server. Keduanya terdiri atas *start line, headers, body* | Semua endpoint |
| **REST API** | Gaya desain API: resource berupa kata benda (`/targets`), aksi ditentukan **method** HTTP, hasil ditandai **status code**, data bertukar sebagai JSON | Bagian 3 |
| **Resource** | "Benda" yang dikelola API, di sini: `target` | `/api/targets` |
| **Endpoint** | Kombinasi **Method + URL** yang punya fungsi tertentu | 3.5 |
| **Route** | Aturan yang memetakan Method + URL ke handler | `targets.routes.js` |
| **Route Params** | Bagian dinamis di path URL (`:id`). **Selalu string**, harus dikonversi dan divalidasi | `/api/targets/:id` |
| **Query Params** | Pasangan `?kunci=nilai` di ujung URL (tidak dipakai di v1.0, tetapi sering tertukar dengan Route Params) | — |
| **HTTP Method** | Kata kerja request: `GET` (baca), `POST` (buat/aksi), `DELETE` (hapus), dst. | Lampiran 6.1 |
| **Headers** | Metadata request/respons berupa pasangan `Nama: nilai` (di luar body). Contoh: `Content-Type`, `Accept`, `Location` | 3.0, 3.2 |
| **`Content-Type`** | Header yang memberi tahu **format body**. Tanpa `application/json`, body JSON tidak di-parse | `POST /api/targets` |
| **Payload / Body** | Data utama yang dibawa request atau respons | Body `POST` |
| **JSON** | Format teks pertukaran data: objek `{}`, array `[]`, string, angka, boolean, `null` | Seluruh API |
| **Middleware** | Fungsi di antara request dan respons yang dijalankan berurutan; bisa mengubah, menjawab, atau meneruskan lewat `next()` | 1.6 |
| **Status Codes** | Angka 3 digit hasil request: `2xx` sukses, `4xx` salah di pihak client, `5xx` salah di pihak server | 3.0, Lampiran 6.2 |
| **`201` / `204`** | `201 Created`: resource baru dibuat. `204 No Content`: sukses tanpa body | `POST` / `DELETE` |
| **Idempotent** | Operasi yang jika diulang menghasilkan keadaan akhir yang sama (`GET`, `DELETE`) | 3.x |
| **In-memory store** | Data yang hidup di RAM proses; hilang saat proses mati | `store.js` |
| **Validation** | Memeriksa input sebelum diproses; tolak lebih awal dengan `400` | `validateTarget.js` |

---

### FASE 2 — Health Checker (Express sebagai HTTP Client)

**Tujuan:** backend bisa mengecek URL target, mengukur latency, dan mengklasifikasi hasilnya.

**Deliverables**

- [ ] `checker.service.js`: kirim `GET` ke target dengan timeout dan batas redirect
- [ ] Pengukuran latency (ms, bulat) sampai header respons diterima
- [ ] Klasifikasi `state` (1.8) dan `errorReason` (1.9)
- [ ] `POST /api/targets/:id/check` menyimpan dan mengembalikan `lastCheck`
- [ ] `GET /api/targets` kini memuat `lastCheck` yang tersimpan

**Definition of Done**

Siapkan target uji: (a) server lokal yang sehat, (b) URL yang sengaja `404`, (c) URL yang sengaja `500`, (d) port mati, (e) domain ngawur, (f) endpoint yang sengaja lambat.

| Target uji | `state` | `statusCode` | `errorReason` |
|---|---|---|---|
| Server lokal sehat | `UP` | 200 | `null` |
| Path tidak ada | `CLIENT_ERROR` | 404 | `null` |
| Endpoint yang melempar error | `SERVER_ERROR` | 500 | `null` |
| `http://localhost:9999` (tidak ada server) | `DOWN` | `null` | `CONNECTION_REFUSED` |
| `http://domain-ngawur-xyz.invalid` | `DOWN` | `null` | `DNS_NOT_FOUND` |
| Endpoint menahan respons > 5 detik | `DOWN` | `null` | `TIMEOUT` |

Semua kasus di atas **harus** mengembalikan `200` dari `POST .../check`. Hanya `id` tidak ada yang `404`.

**Glosarium Fase 2**

| Istilah | Definisi singkat | Dipraktikkan di |
|---|---|---|
| **HTTP Client** | Program yang *mengirim* request (kebalikan server). Di sini: Express sendiri | `checker.service.js` |
| **Outbound / Inbound request** | Outbound = keluar dari kita ke pihak lain; inbound = masuk ke kita | 1.2 |
| **Latency** | Selisih waktu antara request dikirim dan (di proyek ini) header respons diterima, satuan ms | `lastCheck.latencyMs` |
| **TTFB** | *Time To First Byte*: waktu sampai byte pertama respons tiba; pendekatan terdekat dengan definisi latency di sini | 3.3 |
| **Timeout** | Batas waktu tunggu; lewat batas → request dibatalkan dan dianggap gagal | `CHECK_TIMEOUT_MS` |
| **AbortController** | Mekanisme standar untuk membatalkan request yang sedang berjalan (dasar implementasi timeout) | Checker |
| **DNS** | "Buku telepon internet": mengubah nama domain menjadi alamat IP | Tahap 8 di 1.5; `DNS_NOT_FOUND` |
| **TCP handshake** | Proses jabat tangan membuka koneksi sebelum data dikirim | `CONNECTION_REFUSED` |
| **TLS / HTTPS** | Lapisan enkripsi di atas TCP; sertifikat bermasalah → `TLS_ERROR` | 1.9 |
| **Redirect (`3xx`)** | Server menyuruh client pindah ke URL lain lewat header `Location` | `CHECK_MAX_REDIRECTS` |
| **User-Agent** | Header yang memperkenalkan siapa client yang mengirim request | Header ke target |
| **Kelas status code** | Pengelompokan `2xx/3xx/4xx/5xx` yang dipakai untuk menentukan `state` | 1.8 |
| **Asynchronous** | Operasi yang menunggu hal lambat (jaringan) tanpa memblokir program | Seluruh checker |
| **Promise / `async`–`await`** | Objek "janji hasil di masa depan" dan sintaks untuk menunggunya dengan rapi | Checker, controller |
| **Error handling (`try`/`catch`)** | Menangkap kegagalan agar tidak menjatuhkan server; error jaringan target = hasil (`DOWN`), bukan crash | Checker |
| **Separation of concerns** | Satu modul satu tugas: controller mengatur alur, service mengerjakan pengecekan | 2 |

---

### FASE 3 — Frontend Foundation & Integrasi API (CORS muncul di sini)

**Tujuan:** React menampilkan daftar target dan bisa menambah, mengecek, serta menghapus lewat backend. **Tampilan karakter belum perlu rapi; cukup tampilkan teks `state`.**

**Deliverables**

- [ ] Proyek Vite + React berjalan di `5173`
- [ ] `api/client.js` membungkus empat endpoint, dengan penanganan `204` dan `TypeError`
- [ ] `App.jsx`: state sesuai 4.5, memuat data saat pertama tampil
- [ ] `TargetForm`, `TargetList`, `TargetCard` dasar
- [ ] **Tambahkan middleware CORS di backend** setelah melihat error-nya secara langsung
- [ ] Loading state dan pesan error sesuai 4.7

**Definition of Done**

| Uji | Hasil yang diharapkan |
|---|---|
| Buka frontend **sebelum** CORS ditambahkan | Console menampilkan error CORS (catat pesannya untuk belajar) |
| Setelah CORS ditambahkan | Daftar target tampil |
| Tambah target dari form | Muncul di daftar tanpa reload |
| Klik Check | Tombol nonaktif + spinner, lalu `state` tampil |
| Klik Delete | Kartu hilang |
| Matikan backend lalu klik Check | Banner "Tidak bisa terhubung ke backend" (bukan crash) |
| Tab Network | Terlihat request `OPTIONS` (preflight) sebelum `POST` |

**Glosarium Fase 3**

| Istilah | Definisi singkat | Dipraktikkan di |
|---|---|---|
| **SPA (Single Page Application)** | Satu halaman HTML yang kontennya diubah JavaScript tanpa memuat ulang halaman | React |
| **Vite (dev server)** | Alat pengembangan front-end yang menyajikan aplikasi di `localhost:5173` dengan *hot reload* | `frontend/` |
| **Origin** | Kombinasi skema + host + port. Beda salah satunya = beda origin | 1.4 |
| **Same-Origin Policy** | Aturan keamanan browser: JavaScript hanya boleh membaca respons dari origin yang sama, kecuali server mengizinkan | 1.4 |
| **CORS** | Mekanisme **di server** untuk memberi izin origin lain membaca responsnya, lewat header `Access-Control-*`. Penegaknya browser, bukan server | `app.js` (middleware) |
| **Preflight (`OPTIONS`)** | Request "izin dulu" otomatis dari browser sebelum `POST`/`DELETE` lintas origin | 1.4 |
| **`Access-Control-Allow-Origin`** | Header respons berisi origin yang diizinkan | CORS |
| **`fetch`** | API browser untuk mengirim request HTTP dari JavaScript; mengembalikan Promise | `api/client.js` |
| **`response.ok`** | Penanda `true` untuk status `200–299`. **`fetch` tidak melempar error untuk `404`/`500`**; hanya gagal jaringan yang melempar | `api/client.js` |
| **Serialisasi JSON** | `stringify` objek menjadi teks untuk dikirim; `parse` teks menjadi objek saat diterima | Body request/respons |
| **Component / Props** | Potongan UI yang dapat dipakai ulang / data yang dikirim dari induk ke anak | `components/` |
| **State** | Data yang jika berubah memicu React menggambar ulang UI | 4.5 |
| **Controlled input** | Input form yang nilainya dikendalikan state React | `TargetForm` |
| **Side effect (`useEffect`)** | Pekerjaan di luar render (misalnya memanggil API saat pertama tampil) | Load awal |
| **Loading / Error / Success state** | Tiga keadaan standar operasi async yang harus ditangani UI | 4.6 |
| **Environment variable (`VITE_`)** | Konfigurasi di luar kode; di Vite hanya variabel berawalan `VITE_` yang terbuka ke browser | `VITE_API_BASE_URL` |
| **Proxy dev (alternatif CORS)** | Vite meneruskan `/api` ke backend sehingga browser merasa same-origin. Dicatat sebagai alternatif; **v1.0 memakai CORS** agar konsepnya terpraktikkan | `vite.config.js` |

---

### FASE 4 — Pemetaan Karakter, Polish & Hardening

**Tujuan:** karakter anime bereaksi terhadap hasil cek, UI rapi, dan aplikasi tangguh terhadap input aneh.

**Deliverables**

- [ ] `statusMapper.js` sesuai 4.3 (fungsi murni)
- [ ] `CharacterAvatar` + `StatusBadge` di tiap kartu
- [ ] Karakter ringkasan di `Header` sesuai 4.4
- [ ] Tiga aset gambar terpasang, dengan teks alt
- [ ] Format tampilan latency, waktu, dan `errorReason` sesuai 4.8
- [ ] Penanganan edge case (Lampiran 6.3)
- [ ] (Opsional) "Check All" dan auto-refresh berkala dari frontend
- [ ] `README.md`: cara menjalankan backend dan frontend

**Definition of Done**

| Uji | Hasil yang diharapkan |
|---|---|
| Seluruh baris "Tabel uji cepat" (4.3) | Ekspresi sesuai kolom Ekspresi |
| Satu target `panic` di antara target `happy` | Karakter header `panic` |
| Semua target `happy` | Karakter header `happy` |
| Target belum dicek | Kartu `normal`, label "Belum dicek" |
| Klik Check berulang cepat | Hanya satu request per target |
| Semua kasus Lampiran 6.3 | Perilaku sesuai kolom "Perilaku yang benar" |

**Glosarium Fase 4**

| Istilah | Definisi singkat | Dipraktikkan di |
|---|---|---|
| **Derived state** | Nilai yang dihitung dari state lain, bukan disimpan terpisah (mencegah data tidak sinkron) | Ekspresi karakter |
| **Pure function** | Fungsi tanpa efek samping; input sama selalu output sama; mudah diuji | `statusMapper.js` |
| **Threshold (ambang)** | Batas angka yang mengubah keputusan (`500 ms`, `2000 ms`) | `constants.js` |
| **Single source of truth** | Satu tempat resmi untuk tiap data/aturan | 2, 4.3 |
| **Sanitization** | Membersihkan input (trim spasi, normalisasi URL) sebelum dipakai | `POST /api/targets` |
| **SSRF** | Serangan yang menyuruh server mengakses alamat internal lewat input URL; relevan karena backend ini mengambil URL buatan user | 1.10 |
| **Graceful degradation** | Saat sebagian gagal, aplikasi tetap berfungsi dan memberi pesan jelas | 4.7 |
| **Rate limiting (konsep)** | Membatasi jumlah request per waktu agar server tidak kewalahan; belum diimplementasikan, tetapi perlu diketahui | Ide lanjutan |
| **Logging** | Mencatat kejadian server (request, error) untuk debugging | Middleware logger |
| **Manual testing checklist** | Daftar skenario yang dicoba satu per satu sebelum menyatakan selesai | DoD tiap fase |
| **Race condition (UI)** | Dua aksi async saling menimpa hasil (misalnya klik Check dua kali) | `checkingIds` |

---

## 6. Lampiran

### 6.1 HTTP Methods

| Method | Arti | Body request? | Dipakai di proyek ini |
|---|---|---|---|
| `GET` | Mengambil data | Tidak | `/api/targets`; juga method yang dikirim checker ke target |
| `POST` | Membuat resource / memicu aksi | Ya | `/api/targets`, `/api/targets/:id/check` |
| `PUT` | Mengganti seluruh resource | Ya | — |
| `PATCH` | Mengubah sebagian resource | Ya | — |
| `DELETE` | Menghapus resource | Biasanya tidak | `/api/targets/:id` |
| `HEAD` | Seperti `GET` tanpa body respons | Tidak | — (sengaja tidak dipakai, lihat 3.3) |
| `OPTIONS` | Menanyakan method/header apa yang diizinkan | Tidak | Preflight CORS |

### 6.2 HTTP Status Codes

| Kelas | Arti |
|---|---|
| `1xx` | Informasi (jarang dipakai langsung) |
| `2xx` | Berhasil |
| `3xx` | Pengalihan (redirect) |
| `4xx` | Kesalahan di pihak **client** (permintaan salah) |
| `5xx` | Kesalahan di pihak **server** |

| Kode | Nama | Dipakai sebagai |
|---|---|---|
| `200` | OK | Respons sukses `GET` dan `check`; status target sehat |
| `201` | Created | Target berhasil dibuat |
| `204` | No Content | `DELETE` sukses; respons preflight |
| `301` / `302` | Moved / Found | Redirect yang diikuti checker |
| `400` | Bad Request | Validasi gagal, JSON rusak, id tidak valid |
| `401` / `403` | Unauthorized / Forbidden | Status target (diklasifikasi `CLIENT_ERROR`) |
| `404` | Not Found | Target/route tidak ada; juga status target |
| `405` | Method Not Allowed | Alasan checker memakai `GET`, bukan `HEAD` |
| `409` | Conflict | URL duplikat |
| `500` | Internal Server Error | Bug backend; juga status target bermasalah |
| `502` / `503` / `504` | Bad Gateway / Unavailable / Gateway Timeout | Status target (diklasifikasi `SERVER_ERROR`) |

### 6.3 Edge Case & Perilaku yang Benar

| Skenario | Perilaku yang benar |
|---|---|
| URL tanpa skema (`example.com`) | `400 VALIDATION_ERROR` (harus `http://` atau `https://`) |
| Skema terlarang (`file:///etc/passwd`, `ftp://…`) | `400 VALIDATION_ERROR` |
| Nama berisi spasi saja | `400 VALIDATION_ERROR` setelah di-trim |
| URL berakhiran `/` vs tanpa `/` | Dianggap sama untuk deteksi duplikat |
| Target menunjuk ke backend sendiri (`http://localhost:3000/api/targets`) | Valid; hasil `UP` |
| Target mengembalikan `301` → `200` | Redirect diikuti; hasil `UP` dengan status akhir |
| Redirect berputar tanpa akhir | `DOWN`, `TOO_MANY_REDIRECTS` |
| Target menjawab sangat lambat | `DOWN`, `TIMEOUT` setelah `CHECK_TIMEOUT_MS` |
| Sertifikat HTTPS kedaluwarsa | `DOWN`, `TLS_ERROR` |
| `check` pada `id` yang baru dihapus | `404 TARGET_NOT_FOUND`; frontend menghapus kartu dan menampilkan pesan |
| Target dihapus saat pengecekan berjalan | Hasil cek dibuang; tidak ada error; tidak menulis ke `lastCheck` yang sudah tidak ada |
| `id` bernilai `0`, `-1`, `1.5`, `abc` | `400 INVALID_ID` |
| Backend restart | Semua target hilang; frontend `GET` ulang mendapat `[]` |
| Frontend dibuka tetapi backend mati | Banner koneksi (4.7), bukan layar kosong |

### 6.4 Cheat Sheet Headers

| Header | Arah | Fungsi |
|---|---|---|
| `Content-Type` | Request & Response | Format body (`application/json`) |
| `Accept` | Request | Format respons yang diinginkan |
| `Origin` | Request (otomatis oleh browser) | Asal halaman yang memanggil; dasar keputusan CORS |
| `Location` | Response | URL resource baru (`201`) atau tujuan redirect (`3xx`) |
| `Access-Control-Allow-Origin` | Response | Origin yang diizinkan membaca respons |
| `Access-Control-Allow-Methods` | Response (preflight) | Method yang diizinkan |
| `Access-Control-Allow-Headers` | Response (preflight) | Header request yang diizinkan |
| `User-Agent` | Request | Identitas client (checker: `UptimeMonitor/1.0`) |
| `Cache-Control` | Response | Aturan penyimpanan cache |

### 6.5 Ide Lanjutan (di luar v1.0)

| Ide | Konsep baru yang dipelajari |
|---|---|
| Riwayat 20 cek terakhir per target + grafik latency | Struktur data (ring buffer), visualisasi |
| Pengecekan terjadwal di backend (interval) | Timer, concurrency, `setInterval` |
| Simpan ke file JSON atau SQLite | Persistensi, I/O file, database |
| Autentikasi sederhana (API key) | Header `Authorization`, middleware auth |
| Rate limiting dan allowlist host | Keamanan, SSRF mitigation |
| Deploy backend dan frontend | Environment produksi, CORS produksi, HTTPS |
| Notifikasi saat berubah ke `DOWN` | Event, webhook |

---

*Akhir dokumen SPEC.md v1.0*
