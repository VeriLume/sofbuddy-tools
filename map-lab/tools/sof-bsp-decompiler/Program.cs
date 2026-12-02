using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using Decompiler;
using LibBSP;

internal static class Program
{
    private static int Main(string[] args)
    {
        if (args.Length == 0 || Array.IndexOf(args, "--help") >= 0 || Array.IndexOf(args, "-h") >= 0)
        {
            PrintUsage();
            return args.Length == 0 ? 2 : 0;
        }

        try
        {
            string input = Path.GetFullPath(args[0]);
            string output = null;
            bool force = false;
            for (int index = 1; index < args.Length; index++)
            {
                if (args[index] == "--out")
                {
                    if (++index >= args.Length)
                    {
                        throw new ArgumentException("--out requires a .map path");
                    }
                    output = Path.GetFullPath(args[index]);
                }
                else if (args[index] == "--force")
                {
                    force = true;
                }
                else
                {
                    throw new ArgumentException("unknown option: " + args[index]);
                }
            }

            if (!File.Exists(input) || !string.Equals(Path.GetExtension(input), ".bsp", StringComparison.OrdinalIgnoreCase))
            {
                throw new ArgumentException("input must be an existing .bsp file");
            }
            if (string.IsNullOrEmpty(output) || !string.Equals(Path.GetExtension(output), ".map", StringComparison.OrdinalIgnoreCase))
            {
                throw new ArgumentException("--out must name a .map file");
            }
            if (File.Exists(output) && !force)
            {
                throw new IOException("output already exists (pass --force to replace it): " + output);
            }

            CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
            CultureInfo.CurrentUICulture = CultureInfo.InvariantCulture;

            BSP bsp = new BSP(new FileInfo(input), MapType.Undefined);
            if (bsp.MapType != MapType.SoF)
            {
                throw new InvalidDataException(
                    "expected SoF BSP v46, detected " + bsp.MapType + " for " + input);
            }

            Job.Settings settings = new Job.Settings
            {
                noFaceFlags = false,
                brushesToWorld = false,
                noTexCorrection = false,
                noEntCorrection = false,
                openAs = MapType.SoF,
                defaultTextureScale = 0.5f
            };
            Job job = new Job(0, input, settings);
            job.PropertyChanged += delegate { };
            Job.MessageEvent += delegate(object sender, MessageEventArgs message)
            {
                Console.Error.WriteLine(message.message);
                if (message.error)
                {
                    throw new InvalidOperationException(message.message);
                }
            };

            Entities entities = new BSPDecompiler(bsp, job).Decompile();
            new EntityToRadiant(entities, bsp.MapType, job).PostProcessEntities();
            string mapText = new RadiantMapWriter(entities).ParseMap();
            if (string.IsNullOrWhiteSpace(mapText))
            {
                throw new InvalidDataException("decompiler produced an empty map");
            }

            string directory = Path.GetDirectoryName(output);
            if (!string.IsNullOrEmpty(directory))
            {
                Directory.CreateDirectory(directory);
            }
            File.WriteAllText(output, mapText, new UTF8Encoding(false));
            int brushCount = entities.Sum(entity => entity.brushes.Count);
            int sideCount = entities.Sum(entity => entity.brushes.Sum(brush => brush.sides.Count));
            Console.WriteLine(
                "decompiled SoF BSP v46: {0} entities, {1} brushes, {2} sides -> {3}",
                entities.Count,
                brushCount,
                sideCount,
                output);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }

    private static void PrintUsage()
    {
        Console.WriteLine(
            "Usage: sof-bsp-decompiler <input.bsp> --out <output.map> [--force]");
    }
}
