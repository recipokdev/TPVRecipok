// raw-print.exe -- manda un fichero de bytes TAL CUAL a una impresora de Windows (datos "RAW": el driver grafico no interviene).
// Uso: raw-print.exe "<NombreDeLaImpresora>" "<ruta del fichero con los bytes>"
// Lo usa el TPV para la impresion directa (ESC/POS) cuando el driver grafico de una termica saca los tickets en blanco
// (Bixolon SRP-350III de confiteriaochoa, 2026-12-01). Mismo patron que open-drawer-lite.exe: unos pocos KB, .NET Framework 4 que ya trae Windows.
// Salida: 0 = bien; 2 = argumentos; 3 = no se pudo abrir la impresora; 4 = StartDoc; 5 = StartPage; 6 = escritura; 7 = fichero.
// Sintaxis C# 5 a proposito (se compila con el csc.exe que trae Windows, sin SDK): ver build.cmd.
using System;
using System.IO;
using System.Runtime.InteropServices;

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
                    // en trozos de 16 KB: algunos drivers/puertos USB no aceptan escrituras enormes de golpe
                    int offset = 0;
                    while (offset < data.Length)
                    {
                        int count = Math.Min(16384, data.Length - offset);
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
                    }
                }
                finally
                {
                    EndPagePrinter(hPrinter);
                }
            }
            finally
            {
                EndDocPrinter(hPrinter);
            }

            Console.WriteLine("OK " + data.Length);
            return 0;
        }
        finally
        {
            ClosePrinter(hPrinter);
        }
    }
}
