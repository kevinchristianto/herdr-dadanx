# Makes the two blurred copies of a wallpaper that Liquid Glass draws behind its panels: "thick"
# (large panels, only broad color is left) and "thin" (small ones). Needs only Windows PowerShell and .NET.
# $Picture and $Out come from the environment, so no path is ever read as code. Prints one JSON line.
$ErrorActionPreference = 'Stop'
$pic = Get-Item -LiteralPath $env:FROST_PICTURE
$out = $env:FROST_OUT
$md5 = [Security.Cryptography.MD5]::Create()
$key = [BitConverter]::ToString($md5.ComputeHash([Text.Encoding]::UTF8.GetBytes("9|$($pic.FullName)|$($pic.Length)|$($pic.LastWriteTimeUtc.Ticks)"))).Replace('-', '').Substring(0, 12).ToLower()
$thick = Join-Path $out "$key-thick.jpg"; $thin = Join-Path $out "$key-thin.jpg"
Add-Type -AssemblyName System.Drawing, PresentationCore, WindowsBase
# Which way a photo was held (EXIF, 1 to 8): Herdr turns it, so its frost must turn too. .NET's own Bitmap misses some.
$turn = 1; $file = [IO.File]::OpenRead($pic.FullName)
try { $turn = [int][Windows.Media.Imaging.BitmapDecoder]::Create($file, 'DelayCreation', 'None').Frames[0].Metadata.GetQuery('System.Photo.Orientation') } catch {} finally { $file.Dispose() }
if (-not ((Test-Path -LiteralPath $thick) -and (Test-Path -LiteralPath $thin))) {
  Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.Drawing.Drawing2D; using System.Runtime.InteropServices;
public static class Frost {
  static float Lin(int c) { double v = c / 255.0; return (float)(v <= .04045 ? v / 12.92 : Math.Pow((v + .055) / 1.055, 2.4)); }
  static double Srgb(double v) { v = Math.Max(0, Math.Min(1, v)); return 255 * (v <= .0031308 ? v * 12.92 : 1.055 * Math.Pow(v, 1 / 2.4) - .055); }
  static void Box(float[] a, float[] b, int w, int h, int r) {          // one pass, then turned a quarter
    for (int y = 0; y < h; y++) { float s = 0; int o = y * w;
      for (int i = -r; i <= r; i++) s += a[o + Math.Max(0, Math.Min(w - 1, i))];
      for (int x = 0; x < w; x++) { b[x * h + y] = s / (2 * r + 1); s += a[o + Math.Min(w - 1, x + r + 1)] - a[o + Math.Max(0, x - r)]; } } }
  // blur in linear light; sat: saturation; cap: the brightest luminance left, reached softly, so white text stays readable
  public static void Make(string from, string to, int turn, int radius, double sat, double gain, double cap) {
    string tmp = to + "." + System.Diagnostics.Process.GetCurrentProcess().Id + ".tmp";
    try { using (var src = new Bitmap(from)) {
      if (turn > 1 && turn < 9) src.RotateFlip(new[] { RotateFlipType.RotateNoneFlipX, RotateFlipType.Rotate180FlipNone, RotateFlipType.Rotate180FlipX, RotateFlipType.Rotate90FlipX, RotateFlipType.Rotate90FlipNone, RotateFlipType.Rotate270FlipX, RotateFlipType.Rotate270FlipNone }[turn - 2]);
      double small = Math.Min(1, 2560.0 / (1280.0 * src.Height / src.Width));   // a very tall picture: as much work as two screens
      int w = Math.Max(1, (int)Math.Round(1280 * small)), h = Math.Max(1, (int)Math.Round(1280.0 * small * src.Height / src.Width)), n = w * h;
      radius = Math.Max(1, (int)Math.Round(radius * small));
      using (var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb)) {
        using (var g = Graphics.FromImage(bmp)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
          using (var ia = new ImageAttributes()) { ia.SetWrapMode(WrapMode.TileFlipXY); g.DrawImage(src, new Rectangle(0, 0, w, h), 0, 0, src.Width, src.Height, GraphicsUnit.Pixel, ia); } }
        var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
        var px = new byte[d.Stride * h]; Marshal.Copy(d.Scan0, px, 0, px.Length);
        var ch = new float[3][];
        for (int c = 0; c < 3; c++) { var a = new float[n]; var b = new float[n];
          for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) a[y * w + x] = Lin(px[y * d.Stride + x * 3 + c]);
          for (int p = 0; p < 3; p++) { Box(a, b, w, h, radius); Box(b, a, h, w, radius); }
          ch[c] = a; }
        var rnd = new Random(7);
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { int i = y * w + x;
          double B = ch[0][i], G = ch[1][i], R = ch[2][i], L = .0722 * B + .7152 * G + .2126 * R;
          R = Math.Max(0, L + (R - L) * sat) * gain; G = Math.Max(0, L + (G - L) * sat) * gain; B = Math.Max(0, L + (B - L) * sat) * gain;
          L = .0722 * B + .7152 * G + .2126 * R; double k = L > 0 ? cap * (1 - Math.Exp(-L / cap)) / L : 1;
          double t = (rnd.NextDouble() - rnd.NextDouble()) * 2.2; int o = y * d.Stride + x * 3;       // grain: no bands
          px[o] = (byte)Math.Max(0, Math.Min(255, Srgb(B * k) + t + .5)); px[o + 1] = (byte)Math.Max(0, Math.Min(255, Srgb(G * k) + t + .5)); px[o + 2] = (byte)Math.Max(0, Math.Min(255, Srgb(R * k) + t + .5)); }
        Marshal.Copy(px, 0, d.Scan0, px.Length); bmp.UnlockBits(d);
        ImageCodecInfo jpg = null; foreach (var e in ImageCodecInfo.GetImageEncoders()) if (e.MimeType == "image/jpeg") jpg = e;
        using (var q = new EncoderParameters(1)) { q.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 95L); bmp.Save(tmp, jpg, q); }
        try { System.IO.File.Move(tmp, to); } catch (System.IO.IOException) { if (!System.IO.File.Exists(to)) throw; }   // another run made the same one
      } } } finally { System.IO.File.Delete(tmp); } } }
'@
  [void][IO.Directory]::CreateDirectory($out)
  [Frost]::Make($pic.FullName, $thick, $turn, 42, 1.5, 1.35, .075)
  [Frost]::Make($pic.FullName, $thin, $turn, 17, 1.4, 1.2, .075)
}
$img = [Drawing.Image]::FromFile($pic.FullName); $w, $h = $img.Width, $img.Height
if ($turn -in 5..8) { $w, $h = $h, $w }
$img.Dispose()
[Console]::Out.WriteLine((ConvertTo-Json -Compress @{ thick = [IO.Path]::GetFileName($thick); thin = [IO.Path]::GetFileName($thin); w = $w; h = $h }))
