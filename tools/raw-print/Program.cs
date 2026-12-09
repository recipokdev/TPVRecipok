// raw-print.exe -- manda un fichero de bytes TAL CUAL a una impresora de Windows (datos "RAW": el driver grafico no interviene).
// Uso: raw-print.exe "<NombreDeLaImpresora>" "<ruta del fichero con los bytes>"
// Lo usa el TPV para la impresion directa (ESC/POS) cuando el driver grafico de una termica saca los tickets en blanco
// (Bixolon SRP-350III de confiteriaochoa, 2026-12-01). Mismo patron que open-drawer-lite.exe: unos pocos KB, .NET Framework 4 que ya trae Windows.
// 9-dic-2026 (fotos de confiteriaochoa: ticket de una Epson TM-T20III que sale bien al principio y luego son simbolos, los dos documentos seguidos
// mezclados): (1) los datos se mandan en trozos de 4 KB con una pausa de 8 ms, para no desbordar el buffer de impresoras/puertos sin control de flujo;
// (2) si algo falla o pasa de 18 s, el trabajo se ABORTA (AbortPrinter) en vez de cerrarlo con EndDoc: un trabajo a medias deja a la impresora esperando
// el resto de una imagen, y se «come» como datos de imagen el inicio del ticket siguiente (lo que saca simbolos en el siguiente documento).
// Salida: 0 = bien; 2 = argumentos; 3 = no se pudo abrir la impresora; 4 = StartDoc; 5 = StartPage; 6 = escritura; 7 = fichero.
// Sintaxis C# 5 a proposito (se compila con el csc.exe que trae Windows, sin SDK): ver build.cmd.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

class Program
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public class DOCINFO
    {
        [MarshalAs(UnmanagedType.LPWStr)] public string pDocName = "TPV Recipok";
        [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile = null;
        [MarshalAs(UnmanagedType.LPWStr)] public string pDataType = "RAW";
    }

    [DllImport("winspool.drv", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);

    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool ClosePrinter(IntPtr hPrinter);

    [DllImport("winspool.drv", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern int StartDocPrinter(IntPtr hPrinter, int level, [In] DOCINFO di);

    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool EndDocPrinter(IntPtr hPrinter);

    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool AbortPrinter(IntPtr hPrinter);

    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool StartPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool EndPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool WritePrinter(IntPtr hPrinter, byte[] pBytes, int dwCount, out int dwWritten);

    static int Main(string[] args)
    {
        if (args.Length < 2)
        {
            Console.Error.WriteLine("Usage: raw-print.exe \"PrinterName\" \"file.bin\"");
            return 2;
        }

        string printerName = args[0];
        byte[] data;
        try
        {
            data = File.ReadAllBytes(args[1]);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("No se pudo leer el fichero: " + ex.Message);
            return 7;
        }
        if (data.Length == 0)
        {
            Console.Error.WriteLine("Fichero vacio");
            return 7;
        }

        IntPtr hPrinter;
        if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero) || hPrinter == IntPtr.Zero)
        {
            int err = Marshal.GetLastWin32Error();
            Console.Error.WriteLine("OpenPrinter failed (" + err + ") for '" + printerName + "'");
            return 3;
        }

        bool completed = false;
        // Vigilante: si la escritura se queda colgada (cola en pausa, puerto sin respuesta), a los 18 s se aborta el trabajo. AbortPrinter hace que
        // WritePrinter falle y el programa salga limpio, sin dejar un trabajo a medias en la cola.
        Timer watchdog = new Timer(delegate(object state) { if (!completed) { try { AbortPrinter(hPrinter); } catch (Exception) { } } }, null, 18000, Timeout.Infinite);
        try
        {
            DOCINFO di = new DOCINFO();
            int jobId = StartDocPrinter(hPrinter, 1, di);
            if (jobId <= 0)
            {
                int err = Marshal.GetLastWin32Error();
                Console.Error.WriteLine("StartDocPrinter failed (" + err + ")");
                return 4;
            }

            try
            {
                if (!StartPagePrinter(hPrinter))
                {
                    int err = Marshal.GetLastWin32Error();
                    Console.Error.WriteLine("StartPagePrinter failed (" + err + ")");
                    return 5;
                }

                try
                {
                    // en trozos de 4 KB con una pausa corta: algunos drivers/puertos USB no aceptan escrituras enormes de golpe y otros (puertos propios del
                    // fabricante, adaptadores) no frenan al PC cuando el buffer de la impresora se llena
                    int offset = 0;
                    while (offset < data.Length)
                    {
                        int count = Math.Min(4096, data.Length - offset);
                        byte[] chunk = new byte[count];
                        Buffer.BlockCopy(data, offset, chunk, 0, count);
                        int written;
                        if (!WritePrinter(hPrinter, chunk, count, out written) || written != count)
                        {
                            int err = Marshal.GetLastWin32Error();
                            Console.Error.WriteLine("WritePrinter failed (" + err + "), written=" + written + " offset=" + offset);
                            return 6;
                        }
                        offset += count;
                        if (offset < data.Length) Thread.Sleep(8);
                    }
                    completed = true;
                }
                finally
                {
                    EndPagePrinter(hPrinter);
                }
            }
            finally
            {
                // Bien -> se cierra el trabajo; mal -> se aborta para que no quede a medias en la cola.
                if (completed) EndDocPrinter(hPrinter);
                else AbortPrinter(hPrinter);
            }

            Console.WriteLine("OK " + data.Length);
            return 0;
        }
        finally
        {
            completed = true;
            watchdog.Dispose();
            ClosePrinter(hPrinter);
        }
    }
}
