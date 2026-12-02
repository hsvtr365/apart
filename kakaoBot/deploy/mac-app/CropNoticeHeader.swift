import Foundation
import CoreImage
import ImageIO
import UniformTypeIdentifiers
let bytes = FileHandle.standardInput.readDataToEndOfFile()
guard let source = CGImageSourceCreateWithData(bytes as CFData, nil),
      let raw = CIImage(data: bytes) else { exit(1) }
let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
let orientation = (props?[kCGImagePropertyOrientation] as? NSNumber)?.int32Value ?? 1
let image = raw.oriented(forExifOrientation: orientation)
let r = image.extent
// Only the upper header; event/voting tables below must not supply posting dates.
let cropped = image.cropped(to: CGRect(x:r.minX, y:r.minY+r.height*0.55, width:r.width, height:r.height*0.45))
let context = CIContext()
guard let cg = context.createCGImage(cropped, from:cropped.extent) else { exit(1) }
let data = NSMutableData()
guard let destination = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { exit(1) }
CGImageDestinationAddImage(destination, cg, [kCGImageDestinationLossyCompressionQuality:0.95] as CFDictionary)
guard CGImageDestinationFinalize(destination) else { exit(1) }
FileHandle.standardOutput.write(data as Data)
