import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Put,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { FileType } from '@prisma/client';
import type { Request, Response } from 'express';
import { AuthGuard } from '../../auth/auth.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import { AllowRoles } from '../../auth/roles.guard';
import { FilesService } from './files.service';
import { MAX_FILE_BYTES } from './prepare-file';

const TypeParam = () => Param('type', new ParseEnumPipe(FileType));

@Controller()
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Put('application/files/:type')
  @UseGuards(AuthGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 0 },
      defParamCharset: 'utf8', // ชื่อไฟล์ภาษาไทย
    }),
  )
  save(
    @CurrentUser() user: { id: string },
    @TypeParam() type: FileType,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('ต้องแนบไฟล์ในช่อง file');
    return this.files.save(user.id, type, file);
  }

  @Delete('application/files/:type')
  @UseGuards(AuthGuard)
  remove(@CurrentUser() user: { id: string }, @TypeParam() type: FileType) {
    return this.files.remove(user.id, type);
  }

  @Get('application/files/:type')
  @UseGuards(AuthGuard)
  get(
    @CurrentUser() user: { id: string },
    @TypeParam() type: FileType,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.files.send({ userId: user.id }, type, req, res);
  }

  @Get('staff/applications/:id/files/:type')
  @AllowRoles('regis')
  getForStaff(
    @Param('id', ParseUUIDPipe) id: string,
    @TypeParam() type: FileType,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.files.send({ id }, type, req, res);
  }
}
