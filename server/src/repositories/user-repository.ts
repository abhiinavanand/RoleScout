import type { PrismaClient, User } from "@prisma/client";

export class UserRepository {
  constructor(private readonly database: PrismaClient) {}

  findByEmail(email: string): Promise<User | null> {
    return this.database.user.findUnique({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.database.user.findUnique({ where: { id } });
  }

  async hasGoogleOnlyIdentity(userId: string): Promise<boolean> {
    const identity = await this.database.googleIdentity.findUnique({ where: { userId }, select: { createdUser: true } });
    return identity?.createdUser ?? false;
  }

  create(input: { name: string; email: string; passwordHash: string }): Promise<User> {
    return this.database.user.create({ data: input });
  }

  revokeSessions(userId: string): Promise<User> {
    return this.database.user.update({
      where: { id: userId },
      data: { sessionVersion: { increment: 1 } },
    });
  }

  setPassword(userId: string, passwordHash: string): Promise<User> {
    return this.database.$transaction(async (transaction) => {
      const user = await transaction.user.update({ where: { id: userId }, data: { passwordHash, sessionVersion: { increment: 1 } } });
      await transaction.googleIdentity.updateMany({ where: { userId }, data: { createdUser: false } });
      return user;
    });
  }
}
