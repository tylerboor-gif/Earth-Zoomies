// Command packageapp combines the two Go encodings and generates the Mac icon.
package main

import (
	"bytes"
	"debug/macho"
	"encoding/binary"
	"flag"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"math"
	"os"
)

func main() {
	intel := flag.String("intel", "", "Intel Mach-O input")
	arm := flag.String("arm", "", "Apple Silicon Mach-O input")
	executable := flag.String("executable", "", "universal executable output")
	texture := flag.String("texture", "", "Blue Marble JPEG")
	icon := flag.String("icon", "", "ICNS output")
	flag.Parse()
	if err := makeUniversal(*executable, *intel, *arm); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if err := makeIcon(*texture, *icon); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

type fatEntry struct {
	CPU, SubCPU, Offset, Size, Align uint32
}

func makeUniversal(destination, intel, arm string) error {
	const alignment = 14
	offset := uint32(1 << alignment)
	entries := make([]fatEntry, 0, 2)
	payloads := make([][]byte, 0, 2)
	for i, filename := range []string{intel, arm} {
		payload, err := os.ReadFile(filename)
		if err != nil {
			return err
		}
		machine, err := macho.NewFile(bytes.NewReader(payload))
		if err != nil {
			return err
		}
		cpu := []macho.Cpu{macho.CpuAmd64, macho.CpuArm64}[i]
		if machine.Cpu != cpu || machine.Type != macho.TypeExec {
			return fmt.Errorf("%s is not a Darwin %s executable", filename, cpu)
		}
		entries = append(entries, fatEntry{uint32(cpu), machine.SubCpu, offset, uint32(len(payload)), alignment})
		payloads = append(payloads, payload)
		offset = (offset + uint32(len(payload)) + (1<<alignment - 1)) &^ (1<<alignment - 1)
	}

	var header bytes.Buffer
	_ = binary.Write(&header, binary.BigEndian, [2]uint32{macho.MagicFat, uint32(len(entries))})
	_ = binary.Write(&header, binary.BigEndian, entries)
	file, err := os.OpenFile(destination, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0755)
	if err != nil {
		return err
	}
	defer file.Close()
	if _, err = header.WriteTo(file); err != nil {
		return err
	}
	for i, entry := range entries {
		if _, err = file.Seek(int64(entry.Offset), io.SeekStart); err != nil {
			return err
		}
		if _, err = file.Write(payloads[i]); err != nil {
			return err
		}
	}
	return nil
}

func makeIcon(textureFile, output string) error {
	file, err := os.Open(textureFile)
	if err != nil {
		return err
	}
	defer file.Close()
	texture, err := jpeg.Decode(file)
	if err != nil {
		return err
	}
	base := drawIcon(texture)
	var icns bytes.Buffer
	for _, size := range []struct {
		code string
		edge int
	}{
		{"icp4", 16}, {"icp5", 32}, {"icp6", 64},
		{"ic07", 128}, {"ic08", 256}, {"ic09", 512}, {"ic10", 1024},
	} {
		var bitmap bytes.Buffer
		if err := png.Encode(&bitmap, reduceIcon(base, size.edge)); err != nil {
			return err
		}
		icns.WriteString(size.code)
		_ = binary.Write(&icns, binary.BigEndian, uint32(bitmap.Len()+8))
		bitmap.WriteTo(&icns)
	}
	var envelope bytes.Buffer
	envelope.WriteString("icns")
	_ = binary.Write(&envelope, binary.BigEndian, uint32(icns.Len()+8))
	icns.WriteTo(&envelope)
	return os.WriteFile(output, envelope.Bytes(), 0644)
}

func drawIcon(texture image.Image) *image.NRGBA {
	const edge = 1024
	const radius = .59
	const tilt = -24 * math.Pi / 180
	const centerLatitude = 27 * math.Pi / 180
	const centerLongitude = -95 * math.Pi / 180
	sinTilt, cosTilt := math.Sincos(tilt)
	sinLat, cosLat := math.Sincos(centerLatitude)
	sinLon, cosLon := math.Sincos(centerLongitude)
	screen := image.NewNRGBA(image.Rect(0, 0, edge, edge))
	sample := texture.Bounds()
	for row := 0; row < edge; row++ {
		for col := 0; col < edge; col++ {
			x := (float64(col)+.5)*2/edge - 1
			y := (float64(row)+.5)*2/edge - 1
			qx := math.Max(math.Abs(x)-.72, 0)
			qy := math.Max(math.Abs(y)-.72, 0)
			cut := clamp((.23 - math.Hypot(qx, qy)) * edge / 2)
			if cut == 0 {
				continue
			}

			glow := clamp(1 - math.Hypot(x, y)*.85)
			r, g, b := 6+10*glow, 10+17*glow, 19+26*glow

			// The ellipse passes behind the northern edge and ahead of the southern edge.
			ringX, ringY := x*cosTilt+y*sinTilt, -x*sinTilt+y*cosTilt
			ringDistance := math.Abs(math.Hypot(ringX/.81, ringY/.30)-1) * .30
			ring := clamp((.014 - ringDistance) * edge / 2)
			if ringY < 0 {
				r, g, b = blend(r, g, b, 215, 248, 102, ring*.7)
			}

			sx, sy := x/radius, -y/radius
			distance := math.Hypot(sx, sy)
			haze := math.Exp(-math.Abs(distance-1)*32) * .62
			r, g, b = blend(r, g, b, 94, 179, 251, haze)
			if distance <= 1+2.0/edge {
				z := math.Sqrt(math.Max(0, 1-sx*sx-sy*sy))
				latitude := math.Asin(math.Max(-1, math.Min(1, sy*cosLat+z*sinLat)))
				longitude := math.Atan2(
					-sy*sinLat*sinLon+z*cosLat*sinLon+sx*cosLon,
					-sy*sinLat*cosLon+z*cosLat*cosLon-sx*sinLon,
				)
				px := sample.Min.X + int((longitude+math.Pi)/(2*math.Pi)*float64(sample.Dx()-1))
				py := sample.Min.Y + int((math.Pi/2-latitude)/math.Pi*float64(sample.Dy()-1))
				tr, tg, tb, _ := texture.At(px, py).RGBA()
				lighting := .58 + .47*clamp(-.41*sx+.28*sy+.86*z)
				limb := math.Pow(clamp(distance), 9) * .34
				pr, pg, pb := blend(float64(tr>>8)*lighting, float64(tg>>8)*lighting, float64(tb>>8)*lighting, 119, 202, 253, limb)
				r, g, b = blend(r, g, b, pr, pg, pb, clamp((1-distance)*edge/2+.5))
			}
			if ringY >= 0 {
				r, g, b = blend(r, g, b, 221, 255, 98, ring)
			}
			screen.SetNRGBA(col, row, color.NRGBA{
				uint8(math.Min(r, 255)), uint8(math.Min(g, 255)), uint8(math.Min(b, 255)), uint8(255 * cut),
			})
		}
	}
	return screen
}

func blend(r, g, b, red, green, blue, amount float64) (float64, float64, float64) {
	return r + (red-r)*amount, g + (green-g)*amount, b + (blue-b)*amount
}

func clamp(value float64) float64 {
	return math.Max(0, math.Min(1, value))
}

func reduceIcon(base *image.NRGBA, edge int) image.Image {
	factor := base.Bounds().Dx() / edge
	if factor == 1 {
		return base
	}
	reduced := image.NewNRGBA(image.Rect(0, 0, edge, edge))
	for y := 0; y < edge; y++ {
		for x := 0; x < edge; x++ {
			var r, g, b, a int
			for sy := y * factor; sy < (y+1)*factor; sy++ {
				for sx := x * factor; sx < (x+1)*factor; sx++ {
					pixel := base.NRGBAAt(sx, sy)
					alpha := int(pixel.A)
					r += int(pixel.R) * alpha
					g += int(pixel.G) * alpha
					b += int(pixel.B) * alpha
					a += alpha
				}
			}
			if a > 0 {
				reduced.SetNRGBA(x, y, color.NRGBA{uint8(r / a), uint8(g / a), uint8(b / a), uint8(a / (factor * factor))})
			}
		}
	}
	return reduced
}
