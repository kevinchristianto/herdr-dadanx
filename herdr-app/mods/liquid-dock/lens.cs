// lens.exe: the glass of the Liquid Dock layout. It bends the wallpaper at each surface's edge, as
// thick glass does, and writes two transparent PNGs a surface: the glass with its shadow, and its lit
// edge, which goes over the paint the app puts between them (so Glass opacity needs no new pictures).
//
// lens.exe <picture> <folder> <W> <H> <scale> <display> <surface>...   W, H: the window in screen pixels.
// surface: x,y,w,h,radius,bezel,depth,blur,white in screen pixels (white: 0 to 1). scale: screen pixels
// per layout pixel, zoom included; display: Windows' own part of it, as the caller believes.
// Prints one JSON line: { "display": 1.5, "made": [{ "glass": "...", "edge": "..." }] }. `made` is empty
// when `display` isn't what the caller believed; a surface it can't take is null there, and why is on stderr. lens.exe display: prints only { "display": 1.5 }. A glass name ends in the brightest and the darkest
// color behind its text. Names are a hash of all inputs, so nothing is made twice.
// Build: C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /o+ /lib:C:\Windows\Microsoft.NET\Framework64\v4.0.30319\WPF /r:PresentationCore.dll /r:WindowsBase.dll /r:System.Xaml.dll /out:lens.exe lens.cs
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Media;
using System.Windows.Media.Imaging;

static class Lens {
  const string Version = "2";
  const int Keep = 200;                 // pictures in the cache
  const int Most = 16384;               // the longest side of a picture, and how far away a surface may start
  static readonly Regex Mine = new Regex(@"^[0-9a-f]{16}(-[0-9a-f]{6}-[0-9a-f]{6})?\.png$|^[0-9a-f]{16}\.\d+\.tmp$");
  static int W, H, M;                   // the window; the margin a shadow needs
  static float Z;

  static int Main(string[] a) {
    try { Console.Out.WriteLine(Run(a)); return 0; }
    catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
  }

  static float Num(string s, double min, double max) {
    float v;
    if (!float.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out v) || !(v >= min && v <= max)) throw new ArgumentException("not a number from " + min + " to " + max + ": " + s);
    return v;
  }

  static string Run(string[] a) {
    if (a.Length == 1 && a[0] == "display") return "{\"display\":" + Display().ToString(CultureInfo.InvariantCulture) + "}";
    if (a.Length < 7 || a.Length > 22) throw new ArgumentException("usage: lens <picture> <folder> <W> <H> <scale> <display> <surface>...");
    var picture = new FileInfo(a[0]); var folder = new DirectoryInfo(a[1]);
    if (!picture.Exists) throw new ArgumentException("no such picture");
    // The cleaner deletes in this folder, so it must be the lens cache and nothing else.
    if (folder.Name != "lens" || folder.Parent == null || folder.Parent.Name != "backgrounds") throw new ArgumentException("the folder must be backgrounds/lens");
    W = (int)Num(a[2], 100, 16384); H = (int)Num(a[3], 100, 16384); Z = Num(a[4], 0.2, 10); M = (int)Math.Round(48 * Z);
    float believed = Num(a[5], 0.5, 8), display = Display();
    var made = new List<string>();
    if (Math.Abs(display - believed) < 0.01) {
      folder.Create();
      string seen = string.Join("|", Version, picture.FullName, picture.Length, picture.LastWriteTimeUtc.Ticks, W, H, a[4]);
      foreach (var s in a.Skip(6)) {
        var p = s.Split(','); int x, y, w, h, blur; float r, bezel, depth, white;
        try {
          if (p.Length != 9) throw new ArgumentException("not a surface: " + s);
          // It may be taller than the window or start outside it: Summary's column scrolls.
          x = (int)Num(p[0], -Most, Most); y = (int)Num(p[1], -Most, Most); w = (int)Num(p[2], 8, Most - 2 * M); h = (int)Num(p[3], 8, Most - 2 * M);
          if ((long)(w + 2 * M) * (h + 2 * M) > 40000000) throw new ArgumentException("the surface is too large: " + w + "x" + h);
          r = Math.Min(Num(p[4], 0, 4096), Math.Min(w, h) / 2f); bezel = Math.Min(Num(p[5], 1, 4096), Math.Min(w, h) / 2f); depth = Num(p[6], 0, 4096); white = Num(p[8], 0, 1);
          blur = (int)Num(p[7], 0, 400);
        } catch (ArgumentException e) { made.Add("null"); Console.Error.WriteLine(e.Message); continue; }
        string glass = Cached(folder, Hash(seen + "|" + s), "-*", tmp => Glass(tmp, picture, x, y, w, h, r, bezel, depth, blur));
        string edge = Cached(folder, Hash(string.Join("|", Version, a[4], w, h, p[4], p[8])), "", tmp => Edge(tmp, w, h, r, white));
        made.Add("{\"glass\":\"" + glass + "\",\"edge\":\"" + edge + "\"}");
      }
      Clean(folder);
    }
    return "{\"display\":" + display.ToString(CultureInfo.InvariantCulture) + ",\"made\":[" + string.Join(",", made) + "]}";
  }

  static string Hash(string s) { using (var md5 = MD5.Create()) return BitConverter.ToString(md5.ComputeHash(Encoding.UTF8.GetBytes(s)), 0, 8).Replace("-", "").ToLower(); }

  // The file for `hash`, made if missing: written under another name first, so no one sees half a picture.
  static string Cached(DirectoryInfo folder, string hash, string tail, Func<string, string> make) {
    var old = folder.GetFiles(hash + tail + ".png").FirstOrDefault(f => Mine.IsMatch(f.Name));
    if (old != null) { try { old.LastWriteTimeUtc = DateTime.UtcNow; } catch (IOException) { } return old.Name; }
    string tmp = Path.Combine(folder.FullName, hash + "." + Process.GetCurrentProcess().Id + ".tmp");
    try {
      string name = hash + make(tmp) + ".png", to = Path.Combine(folder.FullName, name);
      try { File.Move(tmp, to); } catch (IOException) { if (!File.Exists(to)) throw; } // another run made the same one
      return name;
    } finally { File.Delete(tmp); }
  }
  static void Clean(DirectoryInfo folder) {
    foreach (var f in folder.GetFiles().Where(f => Mine.IsMatch(f.Name)).OrderByDescending(f => f.LastWriteTimeUtc).Where((f, i) => f.Extension == ".tmp" ? f.LastWriteTimeUtc < DateTime.UtcNow.AddHours(-1) : i >= Keep))
      try { f.Delete(); } catch (IOException) { } catch (UnauthorizedAccessException) { }
  }

  // Windows' display scale for the window of the program that started this one, else the main screen's.
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder name, int size);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int id);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetDpiForSystem();
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr p, int what, IntPtr[] info, int size, IntPtr got);
  static float Display() {
    SetProcessDpiAwarenessContext((IntPtr)(-4));
    var info = new IntPtr[6]; uint dpi = 0;
    if (NtQueryInformationProcess(Process.GetCurrentProcess().Handle, 0, info, IntPtr.Size * 6, IntPtr.Zero) == 0)
      EnumWindows((h, l) => { int id; GetWindowThreadProcessId(h, out id); if (id != (int)info[5] || !IsWindowVisible(h)) return true;
        var name = new StringBuilder(64); GetClassName(h, name, 64); bool main = name.ToString() == "Zed::Window"; // Windows adds small ones of its own
        if (main || dpi == 0) dpi = GetDpiForWindow(h); return !main; }, IntPtr.Zero);
    return (dpi > 0 ? dpi : GetDpiForSystem()) / 96f;
  }

  // The wallpaper as the app draws it: cover, centered, one bilinear sample a pixel, turned as the photo says.
  static float[] sharp;
  static readonly Dictionary<int, float[]> blurs = new Dictionary<int, float[]>();
  static float[] Wall(FileInfo picture, int blur) {
    float[] f;
    if (blurs.TryGetValue(blur, out f)) return f;
    if (sharp == null) sharp = Load(picture);
    return blurs[blur] = blur < 1 ? sharp : Blur(sharp, blur);
  }
  static float[] Load(FileInfo picture) {
    int w, h, turn = 1; byte[] raw;
    using (var file = picture.OpenRead()) {
      var frame = BitmapDecoder.Create(file, BitmapCreateOptions.DelayCreation, BitmapCacheOption.None).Frames[0];
      w = frame.PixelWidth; h = frame.PixelHeight;
      if ((long)w * h > 120000000) throw new ArgumentException("the picture is too large");
      try { turn = Convert.ToInt32(((BitmapMetadata)frame.Metadata).GetQuery("System.Photo.Orientation")); } catch (Exception) { }
      raw = new byte[w * h * 4];
      new FormatConvertedBitmap(frame, PixelFormats.Bgr32, null, 0).CopyPixels(raw, w * 4, 0);
    }
    bool side = turn > 4 && turn < 9; int tw = side ? h : w, th = side ? w : h;
    Func<int, int, int> at = (x, y) => {
      switch (turn) {
        case 2: x = w - 1 - x; break;
        case 3: x = w - 1 - x; y = h - 1 - y; break;
        case 4: y = h - 1 - y; break;
        case 5: { int t = x; x = y; y = t; break; }
        case 6: { int t = x; x = y; y = h - 1 - t; break; }
        case 7: { int t = x; x = w - 1 - y; y = h - 1 - t; break; }
        case 8: { int t = x; x = w - 1 - y; y = t; break; }
      }
      return (y * w + x) * 4;
    };
    var o = new float[W * H * 3]; double k = Math.Max((double)W / tw, (double)H / th);
    Parallel.For(0, H, y => {
      double sy = Math.Max(0, Math.Min(th - 1, (y + 0.5 - (H - th * k) / 2) / k - 0.5)); int j = (int)sy, j2 = Math.Min(th - 1, j + 1); float v = (float)(sy - j);
      for (int x = 0; x < W; x++) {
        double sx = Math.Max(0, Math.Min(tw - 1, (x + 0.5 - (W - tw * k) / 2) / k - 0.5)); int i = (int)sx, i2 = Math.Min(tw - 1, i + 1); float u = (float)(sx - i);
        int p = at(i, j), q = at(i2, j), r = at(i, j2), s = at(i2, j2);
        for (int c = 0; c < 3; c++) o[(y * W + x) * 3 + c] = (raw[p + c] * (1 - u) + raw[q + c] * u) * (1 - v) + (raw[r + c] * (1 - u) + raw[s + c] * u) * v;
      }
    });
    return o;
  }

  // Three box passes are close to a gaussian.
  static float[] Blur(float[] s, int r) {
    for (int i = 0; i < 3; i++) { s = Box(s, W, H, r, true); s = Box(s, W, H, r, false); }
    return s;
  }
  static float[] Box(float[] s, int w, int h, int r, bool across) {
    var o = new float[s.Length]; int n = across ? w : h, m = across ? h : w, step = (across ? 1 : w) * 3, next = (across ? w : 1) * 3;
    Parallel.For(0, m, j => {
      for (int c = 0; c < 3; c++) {
        int b = j * next + c; float sum = 0;
        for (int i = -r; i <= r; i++) sum += s[b + Math.Max(0, Math.Min(n - 1, i)) * step];
        for (int i = 0; i < n; i++) {
          o[b + i * step] = sum / (2 * r + 1);
          sum += s[b + Math.Min(n - 1, i + r + 1) * step] - s[b + Math.Max(0, i - r) * step];
        }
      }
    });
    return o;
  }
  static float At(float[] s, float x, float y, int c) {
    x = Math.Max(0, Math.Min(W - 1.001f, x)); y = Math.Max(0, Math.Min(H - 1.001f, y));
    int i = (int)x, j = (int)y; float u = x - i, v = y - j; int p = (j * W + i) * 3 + c;
    return (s[p] * (1 - u) + s[p + 3] * u) * (1 - v) + (s[p + W * 3] * (1 - u) + s[p + W * 3 + 3] * u) * v;
  }
  // Distance to the edge of a rounded box: negative inside.
  static float Sdf(float x, float y, float hw, float hh, float r) {
    float qx = Math.Abs(x) - hw + r, qy = Math.Abs(y) - hh + r;
    float ox = Math.Max(qx, 0), oy = Math.Max(qy, 0);
    return (float)Math.Sqrt(ox * ox + oy * oy) + Math.Min(Math.Max(qx, qy), 0) - r;
  }
  static float Bell(double x) { return (float)Math.Exp(-x * x); }

  // How far a ray that enters the curved edge at t (0 rim, 1 flat) lands from where it started,
  // for glass with a rounded profile: height (1-(1-t)^4)^(1/4), refractive index 1.5.
  static float Bend(float t, float bezel, float depth) {
    if (t >= 1) return 0;
    t = Math.Max(t, 0.015f);
    double u = 1 - t, h = Math.Pow(1 - u * u * u * u, 0.25), slope = u * u * u / Math.Pow(1 - u * u * u * u, 0.75) * depth / bezel;
    double a = Math.Atan(slope), b = Math.Asin(Math.Sin(a) / 1.5);
    return (float)(Math.Tan(a - b) * (h * depth + depth));
  }

  // Colors are blue, green, red throughout.
  static readonly float[] Spread = { 1.02f, 1f, 0.98f }, Luma = { 0.114f, 0.587f, 0.299f };

  static string Glass(string file, FileInfo picture, int X, int Y, int w, int h, float r, float bezel, float depth, int blur) {
    float[] seen = Wall(picture, blur), rim = Wall(picture, (int)Math.Max(1, Math.Round(2 * Z)));
    int ow = w + 2 * M, oh = h + 2 * M; var o = new byte[ow * oh * 4]; float hw = w / 2f, hh = h / 2f;
    Parallel.For(0, oh, py => {
      var rgb = new float[3];
      for (int px = 0; px < ow; px++) {
        float x = px - M + 0.5f - hw, y = py - M + 0.5f - hh, d = Sdf(x, y, hw, hh, r), cover = Math.Max(0, Math.Min(1, 0.5f - d));
        // Shadow: wide and low, and a tight one where the glass touches. It fades before the picture ends.
        float sh = 1 - (1 - 0.26f * Bell(Math.Max(0, Sdf(x, y - 10 * Z, hw, hh, r) + 6 * Z) / (20 * Z))) * (1 - 0.10f * Bell(Math.Max(0, d) / (1.5 * Z)));
        sh *= Math.Min(1, Math.Min(Math.Min(px, ow - 1 - px), Math.Min(py, oh - 1 - py)) / (14 * Z));
        int at = (py * ow + px) * 4;
        if (cover <= 0) { o[at + 3] = (byte)(255 * sh + 0.5f); continue; }
        float nx = Sdf(x + 0.5f, y, hw, hh, r) - Sdf(x - 0.5f, y, hw, hh, r), ny = Sdf(x, y + 0.5f, hw, hh, r) - Sdf(x, y - 0.5f, hw, hh, r), nl = (float)Math.Sqrt(nx * nx + ny * ny) + 1e-5f;
        float t = Math.Min(1, Math.Max(0, -d) / bezel), bend = Bend(t, bezel, depth), clear = (1 - t) * (1 - t), lum = 0;
        for (int c = 0; c < 3; c++) {
          float gx = X + hw + x - nx / nl * bend * Spread[c], gy = Y + hh + y - ny / nl * bend * Spread[c];
          rgb[c] = At(seen, gx, gy, c) * (1 - clear) + (clear > 0 ? At(rim, gx, gy, c) * clear : 0);
          lum += Luma[c] * rgb[c];
        }
        float al = cover + sh * (1 - cover); // glass over its own shadow, in straight alpha
        for (int c = 0; c < 3; c++) o[at + c] = (byte)(Math.Max(0, Math.Min(255, lum + (rgb[c] - lum) * 1.25f)) * cover / al + 0.5f);
        o[at + 3] = (byte)(255 * al + 0.5f);
      }
    });
    Save(file, o, ow, oh);
    return Extremes(o, ow, w, h);
  }

  // Light and shade at the rim, and the milky white, as one layer: what it does to a color v is v * keep + add.
  static string Edge(string file, int w, int h, float r, float white) {
    var o = new byte[(w + 2 * M) * (h + 2 * M) * 4]; int ow = w + 2 * M; float hw = w / 2f, hh = h / 2f;
    Parallel.For(0, h, py => {
      for (int px = 0; px < w; px++) {
        float x = px + 0.5f - hw, y = py + 0.5f - hh, d = Sdf(x, y, hw, hh, r), cover = Math.Max(0, Math.Min(1, 0.5f - d));
        if (cover <= 0) continue;
        float nx = Sdf(x + 0.5f, y, hw, hh, r) - Sdf(x - 0.5f, y, hw, hh, r), ny = Sdf(x, y + 0.5f, hw, hh, r) - Sdf(x, y - 0.5f, hw, hh, r), nl = (float)Math.Sqrt(nx * nx + ny * ny) + 1e-5f;
        // Light from the top left; glass also lights up at the opposite corner.
        float f = -(nx / nl * 0.55f + ny / nl * 0.835f), lit = f > 0 ? (float)Math.Pow(f, 2.4) : 0.6f * (float)Math.Pow(-f, 3);
        float hair = Bell((-d - 0.6 * Z) / (0.6 * Z)), glow = (float)Math.Exp(-Math.Max(0, -d) / (7 * Z)), dim = 0.05f * Bell((-d - 3.2 * Z) / (2.6 * Z));
        float milk = white * (1 - 0.45f * (y + hh) / h), shade = 1 - dim * (1 - 0.6f * lit), shine = Math.Min(1, hair * (0.26f + 0.50f * lit) + glow * 0.08f * lit);
        float keep = (1 - milk) * shade * (1 - shine), add = milk * shade * (1 - shine) + shine;
        int at = ((py + M) * ow + px + M) * 4;
        o[at] = o[at + 1] = o[at + 2] = (byte)(255 * Math.Min(1, add / Math.Max(1e-4f, 1 - keep)) + 0.5f);
        o[at + 3] = (byte)(255 * (1 - keep) * cover + 0.5f);
      }
    });
    Save(file, o, ow, h + 2 * M);
    return "";
  }

  // "-ffffff-000000": the brightest and the darkest patch, 6 layout pixels wide, where text can be.
  static string Extremes(byte[] o, int ow, int w, int h) {
    int cell = Math.Max(1, (int)(6 * Z)), inset = (int)Math.Min(8 * Z, Math.Min(w, h) / 4f); double hi = -1, lo = 9; string bright = "", dark = "";
    for (int y = inset; y + cell <= h - inset; y += cell) for (int x = inset; x + cell <= w - inset; x += cell) {
      var sum = new double[3];
      for (int j = 0; j < cell; j++) for (int i = 0; i < cell; i++) for (int c = 0; c < 3; c++) sum[c] += o[((y + M + j) * ow + x + M + i) * 4 + c];
      for (int c = 0; c < 3; c++) sum[c] /= cell * cell;
      double l = 0.2126 * Math.Pow(sum[2] / 255, 2.2) + 0.7152 * Math.Pow(sum[1] / 255, 2.2) + 0.0722 * Math.Pow(sum[0] / 255, 2.2);
      string name = "-" + string.Concat(new[] { 2, 1, 0 }.Select(c => ((int)Math.Round(sum[c])).ToString("x2")));
      if (l > hi) { hi = l; bright = name; }
      if (l < lo) { lo = l; dark = name; }
    }
    return bright == "" ? "-808080-808080" : bright + dark;
  }

  static void Save(string file, byte[] o, int w, int h) {
    var png = new PngBitmapEncoder(); png.Frames.Add(BitmapFrame.Create(BitmapSource.Create(w, h, 96, 96, PixelFormats.Bgra32, null, o, w * 4)));
    using (var f = File.Create(file)) png.Save(f);
  }
}
