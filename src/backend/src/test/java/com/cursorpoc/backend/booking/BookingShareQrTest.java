package com.cursorpoc.backend.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.cursorpoc.backend.service.SifenQrImageService;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.LuminanceSource;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

/**
 * RSV-10 criterio 2: the QR really encodes the address with its origin (decoded back with zxing).
 */
class BookingShareQrTest {

  private static String decode(byte[] png) throws Exception {
    BufferedImage image = ImageIO.read(new ByteArrayInputStream(png));
    int[] pixels =
        image.getRGB(0, 0, image.getWidth(), image.getHeight(), null, 0, image.getWidth());
    LuminanceSource source = new RGBLuminanceSource(image.getWidth(), image.getHeight(), pixels);
    return new MultiFormatReader().decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
  }

  @Test
  void theQrDecodesBackToTheAddressWithItsOrigin() throws Exception {
    String url = "https://app.example.com/r/salon-bella?c=local";

    byte[] png = new SifenQrImageService().renderPng(url, 720);

    assertThat(png).startsWith(new byte[] {(byte) 0x89, 'P', 'N', 'G'});
    assertThat(decode(png)).isEqualTo(url);
  }
}
