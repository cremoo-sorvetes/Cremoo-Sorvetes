<?php
declare(strict_types=1);

use NFePHP\DA\NFe\Danfce;
use NFePHP\DA\Legacy\Pdf;

final class CremooDanfce extends Danfce
{
    protected function pagType($type)
    {
        return match ($type) {
            17 => 'PIX DINÂMICO',
            20 => 'PIX ESTÁTICO',
            default => parent::pagType($type),
        };
    }

    protected function calculateHeightItens($descriptionWidth)
    {
        $measure = new Pdf();
        $measure->setFont('arial', 'B', 8);
        $width = $this->paperwidth - 2 * $this->margem;
        $height = 5;
        $this->itens = [];
        foreach ($this->det as $item) {
            $product = $item->getElementsByTagName('prod')->item(0);
            $description = $this->getTagValue($product, 'xProd');
            $measureText = mb_convert_encoding($description, 'ISO-8859-1', 'UTF-8');
            $descriptionHeight = max(1, $measure->wordWrap($measureText, $width - 1)) * 3;
            $quantity = rtrim(rtrim(number_format((float)$this->getTagValue($product, 'qCom'), 4, ',', '.'), '0'), ',');
            $unit = $this->getTagValue($product, 'uCom');
            $unitValue = number_format((float)$this->getTagValue($product, 'vUnCom'), 2, ',', '.');
            $this->itens[] = [
                'code' => $item->getAttribute('nItem') . ' · Cód. ' . $this->getTagValue($product, 'cProd'),
                'description' => $description,
                'height' => $descriptionHeight,
                'quantity' => "$quantity $unit × $unitValue",
                'total' => number_format((float)$this->getTagValue($product, 'vProd'), 2, ',', '.'),
            ];
            $height += $descriptionHeight + 7;
        }
        return $height;
    }

    protected function blocoIII($y)
    {
        $end = $y + $this->bloco3H;
        $regular = ['font' => 'arial', 'size' => 7, 'style' => ''];
        $bold = ['font' => 'arial', 'size' => 8, 'style' => 'B'];
        $this->pdf->textBox($this->margem, $y, $this->wPrint, 4, 'Itens da NFC-e', $bold, 'T', 'L', false);
        $y += 4;
        foreach ($this->itens as $item) {
            $this->pdf->textBox($this->margem, $y, $this->wPrint, 3, $item['code'], $regular, 'T', 'L', false);
            $y += 3;
            $this->pdf->textBox($this->margem, $y, $this->wPrint - 1, $item['height'], $item['description'], $bold, 'T', 'L', false, '', false);
            $y += $item['height'];
            $this->pdf->textBox($this->margem, $y, $this->wPrint * 0.62, 3, $item['quantity'], $regular, 'T', 'L', false);
            $this->pdf->textBox($this->margem + $this->wPrint * 0.62, $y, $this->wPrint * 0.38, 3, 'R$ ' . $item['total'], $bold, 'T', 'R', false);
            $y += 4;
        }
        $this->pdf->dashedHLine($this->margem, $end, $this->wPrint, 0.1, 30);
        return $end;
    }
}

function renderCremooDanfe(string $xml, int $paperWidth): string
{
    $danfe = new CremooDanfce($xml);
    $danfe->setPaperWidth($paperWidth);
    $danfe->setMargins(3);
    $danfe->setFont('arial');
    $logoPath = __DIR__ . '/../assets/mooberry.png';
    if (!is_readable($logoPath)) {
        return $danfe->render();
    }

    // Flatten transparent artwork onto white before the library converts it to grayscale.
    $logo = imagecreatefrompng($logoPath);
    if (!$logo) {
        return $danfe->render();
    }
    $width = imagesx($logo);
    $height = imagesy($logo);
    $paper = imagecreatetruecolor($width, $height);
    imagefill($paper, 0, 0, imagecolorallocate($paper, 255, 255, 255));
    imagecopy($paper, $logo, 0, 0, 0, 0, $width, $height);
    ob_start();
    imagejpeg($paper, null, 90);
    $artwork = ob_get_clean();
    return $danfe->render('data://text/plain;base64,' . base64_encode($artwork));
}
